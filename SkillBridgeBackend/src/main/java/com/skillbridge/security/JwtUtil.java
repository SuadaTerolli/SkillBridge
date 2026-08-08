package com.skillbridge.security;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.Locator;
import io.jsonwebtoken.ProtectedHeader;
import io.jsonwebtoken.security.Keys;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.security.PublicKey;
import java.util.UUID;

/**
 * Validates Supabase JWTs.
 *
 * <p>Two modes are supported:
 *
 * <ol>
 *   <li><b>HS256</b> — legacy Supabase projects with a single shared secret.
 *       The secret is read from {@code SUPABASE_JWT_SECRET}.</li>
 *   <li><b>ES256 / RS256</b> — current Supabase default, asymmetric per-key
 *       signing. Public keys are fetched from the project's JWKS endpoint
 *       at {@code <project>.supabase.co/auth/v1/.well-known/jwks.json} and
 *       looked up by the JWT header's {@code kid}.</li>
 * </ol>
 *
 * <p>The mode is chosen automatically per token by inspecting the JWT
 * header's {@code alg} claim. This means a project that has migrated from
 * HS256 to ES256 keeps working for both old and new tokens.
 */
@Component
public class JwtUtil {

    private static final Logger log = LoggerFactory.getLogger(JwtUtil.class);

    private final SecretKey hmacKey;
    private final int hmacKeyByteLength;
    private final boolean hmacKeyConfigured;

    @Autowired
    private SupabaseJwksService jwksService;

    private static final ThreadLocal<String> LAST_FAILURE = new ThreadLocal<>();

    public static String lastFailureReason() {
        return LAST_FAILURE.get();
    }
    public static void clearLastFailure() {
        LAST_FAILURE.remove();
    }

    public JwtUtil(@Value("${supabase.jwt.secret:}") String jwtSecret) {
        if (jwtSecret == null || jwtSecret.isBlank()) {
            // No HMAC secret configured. That's fine if the project uses
            // asymmetric keys exclusively. We construct a 32-byte zero key
            // so HMAC verification is *technically* possible but will fail
            // — the JWKS path is the real one for new projects.
            byte[] zero = new byte[32];
            this.hmacKey = Keys.hmacShaKeyFor(zero);
            this.hmacKeyByteLength = 0;
            this.hmacKeyConfigured = false;
            log.warn("supabase.jwt.secret is not set. Tokens will only be verifiable via the project's JWKS (asymmetric keys).");
        } else {
            byte[] secretBytes = jwtSecret.getBytes(StandardCharsets.UTF_8);
            this.hmacKeyByteLength = secretBytes.length;
            this.hmacKeyConfigured = true;
            this.hmacKey = Keys.hmacShaKeyFor(secretBytes);
        }
    }

    @PostConstruct
    public void warmUpJwks() {
        // Fetch the JWKS once on startup so the first authenticated request
        // doesn't pay the cost.
        try {
            if (jwksService != null) jwksService.refresh();
        } catch (Exception e) {
            log.warn("Initial JWKS fetch failed (will retry lazily on first verify): {}", e.getMessage());
        }
    }

    public int getSecretByteLength() {
        return hmacKeyByteLength;
    }

    public UUID extractUserId(String token) {
        String subject = extractAllClaims(token).getSubject();
        return UUID.fromString(subject);
    }

    public String extractEmail(String token) {
        return extractAllClaims(token).get("email", String.class);
    }

    public String extractRole(String token) {
        return extractAllClaims(token).get("role", String.class);
    }

    public boolean isTokenValid(String token) {
        try {
            extractAllClaims(token);
            LAST_FAILURE.remove();
            return true;
        } catch (JwtException e) {
            String reason = e.getClass().getSimpleName() + ": " + e.getMessage();
            LAST_FAILURE.set(reason);
            log.warn("JWT rejected — {}", reason);
            return false;
        }
    }

    private Claims extractAllClaims(String token) {
        Locator<Key> keyLocator = new Locator<Key>() {
            @Override
            public Key locate(io.jsonwebtoken.Header header) {
                if (header instanceof ProtectedHeader ph) {
                    String alg = ph.getAlgorithm();
                    if (alg == null) return hmacKey;
                    if (alg.startsWith("HS")) {
                        return hmacKey;
                    }
                    String kid = ph.getKeyId();
                    PublicKey pk = jwksService.getKey(kid);
                    if (pk == null) {
                        // One forced refresh in case Supabase rotated keys.
                        jwksService.refresh();
                        pk = jwksService.getKey(kid);
                    }
                    if (pk == null) {
                        throw new io.jsonwebtoken.security.SignatureException(
                            "No JWKS public key found for kid=" + kid + " (alg=" + alg + "). " +
                            "Check that supabase.url is set in the backend .env so the JWKS endpoint is reachable.");
                    }
                    return pk;
                }
                return hmacKey;
            }
        };

        return Jwts.parser()
                .keyLocator(keyLocator)
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }

    /**
     * Decodes the token without enforcing the signature, then attempts a
     * real verification — used by {@code POST /api/auth/jwt-debug} so we can
     * see exactly why a given token doesn't validate.
     */
    public java.util.Map<String, Object> describe(String token) {
        java.util.Map<String, Object> out = new java.util.LinkedHashMap<>();
        if (token == null || token.isBlank()) {
            out.put("error", "no token supplied");
            return out;
        }
        String[] parts = token.split("\\.");
        if (parts.length < 2) {
            out.put("error", "token does not look like a JWT");
            return out;
        }
        try {
            java.util.Base64.Decoder b64 = java.util.Base64.getUrlDecoder();
            out.put("headerJson", new String(b64.decode(parts[0]), StandardCharsets.UTF_8));
            out.put("payloadJson", new String(b64.decode(parts[1]), StandardCharsets.UTF_8));
        } catch (Exception e) {
            out.put("decodeError", e.getMessage());
        }
        try {
            Claims claims = extractAllClaims(token);
            out.put("signatureValid", true);
            out.put("subject", claims.getSubject());
            out.put("issuer", claims.getIssuer());
            out.put("expired", false);
        } catch (io.jsonwebtoken.ExpiredJwtException e) {
            out.put("signatureValid", true);
            out.put("expired", true);
            out.put("error", e.getMessage());
        } catch (io.jsonwebtoken.security.SignatureException e) {
            out.put("signatureValid", false);
            out.put("error", e.getMessage());
            out.put("hint",
                "Token signature failed to verify. If the JWT header shows alg=ES256 / RS256, " +
                "the backend needs supabase.url set so it can fetch the JWKS public keys. " +
                "If alg=HS256, copy the project's JWT Secret into SUPABASE_JWT_SECRET.");
        } catch (Exception e) {
            out.put("signatureValid", false);
            out.put("error", e.getClass().getSimpleName() + ": " + e.getMessage());
        }
        out.put("hmacSecretConfigured", hmacKeyConfigured);
        out.put("hmacSecretByteLength", hmacKeyByteLength);
        out.put("jwksKidsLoaded", jwksService == null ? java.util.Map.of() : jwksService.snapshot());
        return out;
    }
}
