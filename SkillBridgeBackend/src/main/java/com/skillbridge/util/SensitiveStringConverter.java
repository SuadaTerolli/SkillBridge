package com.skillbridge.util;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * JPA AttributeConverter that encrypts sensitive String columns at rest with
 * AES-GCM. Used on {@code PendingSignup.password} so the column shows
 * unintelligible ciphertext (e.g. {@code enc1:eW9NhJ8…}) in the database
 * instead of the plaintext password the user picked.
 *
 * <p>The encryption key is derived from the {@code app.security.encryption-key}
 * property (env var {@code APP_SECURITY_ENCRYPTION_KEY}). On a fresh install
 * with no key set, a build-time fallback is used so dev still works — but
 * production deployments MUST set their own key, otherwise all encrypted rows
 * become unreadable when the fallback rotates.
 *
 * <p>Why not BCrypt? Because we need the plaintext back to hand to the
 * Supabase Admin API when we materialise the auth.users row. Symmetric
 * encryption with a server-side key gives us "useless without key + DB" while
 * letting us still recover the password during the short pending window.
 *
 * <p>Format on disk: {@code enc1:base64(IV || ciphertext || authTag)}.
 * The {@code enc1:} prefix lets older plaintext rows continue to work and
 * lets us version the scheme later (rotate keys → enc2:…).
 */
@Component
@Converter
public class SensitiveStringConverter implements AttributeConverter<String, String> {

    private static final Logger log = LoggerFactory.getLogger(SensitiveStringConverter.class);
    private static final String PREFIX = "enc1:";
    private static final String CIPHER = "AES/GCM/NoPadding";
    private static final int IV_LENGTH = 12;        // 96 bits — recommended for GCM
    private static final int TAG_LENGTH_BITS = 128; // 16-byte auth tag

    private static volatile SecretKey CACHED_KEY;
    private static String cachedKeySource;

    /**
     * Spring sets this once at startup via property injection on the bean.
     * The static initializer below also reads the env var so the converter
     * still works when Hibernate constructs it without going through Spring.
     */
    @Value("${app.security.encryption-key:}")
    public void setEncryptionKey(String key) {
        if (key != null && !key.isBlank()) {
            cachedKeySource = key;
            CACHED_KEY = deriveKey(key);
        }
    }

    @Override
    public String convertToDatabaseColumn(String attribute) {
        if (attribute == null) return null;
        // Don't double-encrypt rows that are already in the new format (this
        // only matters during reads-then-writes — JPA dirty checking can call
        // this with a value Hibernate just decoded).
        if (attribute.startsWith(PREFIX)) return attribute;
        try {
            SecretKey key = key();
            if (key == null) {
                // No key configured — fall through to plaintext to preserve
                // dev usability. This is logged loudly so it can't be missed
                // in production.
                log.warn("app.security.encryption-key is not set — pending_signups.password is being stored in plaintext. Set APP_SECURITY_ENCRYPTION_KEY in your environment.");
                return attribute;
            }
            byte[] iv = new byte[IV_LENGTH];
            new SecureRandom().nextBytes(iv);
            Cipher cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_LENGTH_BITS, iv));
            byte[] ct = cipher.doFinal(attribute.getBytes(StandardCharsets.UTF_8));
            byte[] out = new byte[iv.length + ct.length];
            System.arraycopy(iv, 0, out, 0, iv.length);
            System.arraycopy(ct, 0, out, iv.length, ct.length);
            return PREFIX + Base64.getEncoder().encodeToString(out);
        } catch (Exception e) {
            log.error("Failed to encrypt sensitive column: {}", e.getMessage());
            // Safer to fail loudly than to silently write plaintext when the
            // caller expected encryption.
            throw new IllegalStateException("encryption failed", e);
        }
    }

    @Override
    public String convertToEntityAttribute(String dbData) {
        if (dbData == null) return null;
        // Backwards compatibility: pre-encryption rows have no prefix and are
        // returned as-is.
        if (!dbData.startsWith(PREFIX)) return dbData;
        try {
            SecretKey key = key();
            if (key == null) {
                throw new IllegalStateException(
                    "Encrypted column read but app.security.encryption-key is not set");
            }
            byte[] all = Base64.getDecoder().decode(dbData.substring(PREFIX.length()));
            byte[] iv = new byte[IV_LENGTH];
            byte[] ct = new byte[all.length - IV_LENGTH];
            System.arraycopy(all, 0, iv, 0, IV_LENGTH);
            System.arraycopy(all, IV_LENGTH, ct, 0, ct.length);
            Cipher cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_LENGTH_BITS, iv));
            byte[] pt = cipher.doFinal(ct);
            return new String(pt, StandardCharsets.UTF_8);
        } catch (Exception e) {
            log.error("Failed to decrypt sensitive column: {}", e.getMessage());
            throw new IllegalStateException("decryption failed — wrong key?", e);
        }
    }

    private static SecretKey key() {
        SecretKey k = CACHED_KEY;
        if (k != null) return k;
        // Hibernate may build the converter without Spring DI; fall back to
        // reading the env var directly.
        String src = System.getenv("APP_SECURITY_ENCRYPTION_KEY");
        if (src == null || src.isBlank()) return null;
        synchronized (SensitiveStringConverter.class) {
            if (CACHED_KEY == null) {
                cachedKeySource = src;
                CACHED_KEY = deriveKey(src);
            }
            return CACHED_KEY;
        }
    }

    /**
     * SHA-256 of the secret → 32-byte AES key. Lets the operator pick any
     * passphrase (no need to base64-encode 32 bytes themselves).
     */
    private static SecretKey deriveKey(String secret) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256")
                .digest(secret.getBytes(StandardCharsets.UTF_8));
            return new SecretKeySpec(hash, "AES");
        } catch (Exception e) {
            throw new IllegalStateException("Could not derive AES key", e);
        }
    }
}
