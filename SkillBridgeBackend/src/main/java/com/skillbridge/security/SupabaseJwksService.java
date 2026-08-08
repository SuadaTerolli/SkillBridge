package com.skillbridge.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;

import java.math.BigInteger;
import java.security.AlgorithmParameters;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.security.spec.RSAPublicKeySpec;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Fetches and caches the public keys Supabase publishes at
 * {@code <project>.supabase.co/auth/v1/.well-known/jwks.json}.
 *
 * <p>Supabase moved away from a single shared HMAC secret towards
 * project-specific asymmetric signing keys (ES256 / RS256). When a JWT
 * arrives we read its {@code kid} (Key ID) header, ask this service for
 * the matching {@link PublicKey}, and let JJWT verify the signature.
 *
 * <p>Caches keys in memory. If a request comes in with a {@code kid} we
 * haven't seen, we re-fetch the JWKS once (a key rotation may have
 * happened). We don't expire the cache aggressively — Supabase rotates
 * rarely and an outdated cache just produces a verification error that's
 * easy to spot.
 */
@Component
public class SupabaseJwksService {

    private static final Logger log = LoggerFactory.getLogger(SupabaseJwksService.class);
    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Value("${supabase.url:}")
    private String supabaseUrl;

    private final ConcurrentHashMap<String, PublicKey> keys = new ConcurrentHashMap<>();
    private final AtomicLong lastFetchMs = new AtomicLong(0);

    private static final long MIN_REFRESH_INTERVAL_MS = 60_000; // don't hammer Supabase

    /**
     * Returns the public key for the given {@code kid}, fetching the JWKS if
     * needed. Returns null if the key truly isn't in the JWKS.
     */
    public PublicKey getKey(String kid) {
        if (kid == null) return null;
        PublicKey cached = keys.get(kid);
        if (cached != null) return cached;
        // Cache miss — refresh once (rate-limited).
        long now = System.currentTimeMillis();
        if (now - lastFetchMs.get() > MIN_REFRESH_INTERVAL_MS) {
            refresh();
        }
        return keys.get(kid);
    }

    /**
     * Force-fetch the JWKS. Idempotent — keys with a matching {@code kid}
     * are overwritten, others are left in place.
     */
    public synchronized void refresh() {
        if (supabaseUrl == null || supabaseUrl.isBlank()) {
            log.warn("SupabaseJwksService.refresh() called but supabase.url is not configured.");
            return;
        }
        String url = supabaseUrl + "/auth/v1/.well-known/jwks.json";
        try {
            String body = WebClient.builder().build()
                .get()
                .uri(url)
                .retrieve()
                .bodyToMono(String.class)
                .block();
            if (body == null || body.isBlank()) {
                log.warn("Empty JWKS response from {}", url);
                return;
            }
            JsonNode root = MAPPER.readTree(body);
            JsonNode jwks = root.has("keys") ? root.get("keys") : root;
            if (jwks == null || !jwks.isArray()) {
                log.warn("JWKS at {} did not contain a 'keys' array. Body: {}", url, body);
                return;
            }
            int loaded = 0;
            for (JsonNode jwk : jwks) {
                String kid = jwk.has("kid") ? jwk.get("kid").asText(null) : null;
                String kty = jwk.has("kty") ? jwk.get("kty").asText(null) : null;
                if (kid == null || kty == null) continue;
                try {
                    PublicKey pk = jwkToPublicKey(jwk, kty);
                    if (pk != null) {
                        keys.put(kid, pk);
                        loaded++;
                    }
                } catch (Exception e) {
                    log.warn("Could not parse JWK kid={}, kty={}: {}", kid, kty, e.getMessage());
                }
            }
            lastFetchMs.set(System.currentTimeMillis());
            log.info("Loaded {} Supabase JWKS public key(s) from {}", loaded, url);
        } catch (Exception e) {
            log.error("Failed to fetch Supabase JWKS at {}: {}", url, e.getMessage());
        }
    }

    /** Convert a single JWK entry to a Java {@link PublicKey}. */
    private static PublicKey jwkToPublicKey(JsonNode jwk, String kty) throws Exception {
        Base64.Decoder b64 = Base64.getUrlDecoder();
        if ("EC".equalsIgnoreCase(kty)) {
            String crv = jwk.has("crv") ? jwk.get("crv").asText() : "P-256";
            String x = jwk.get("x").asText();
            String y = jwk.get("y").asText();
            BigInteger xCoord = new BigInteger(1, b64.decode(x));
            BigInteger yCoord = new BigInteger(1, b64.decode(y));
            String stdName = mapCurve(crv);
            AlgorithmParameters params = AlgorithmParameters.getInstance("EC");
            params.init(new java.security.spec.ECGenParameterSpec(stdName));
            ECParameterSpec ecSpec = params.getParameterSpec(ECParameterSpec.class);
            ECPublicKeySpec keySpec = new ECPublicKeySpec(new ECPoint(xCoord, yCoord), ecSpec);
            return KeyFactory.getInstance("EC").generatePublic(keySpec);
        }
        if ("RSA".equalsIgnoreCase(kty)) {
            String n = jwk.get("n").asText();
            String e = jwk.get("e").asText();
            BigInteger modulus = new BigInteger(1, b64.decode(n));
            BigInteger exponent = new BigInteger(1, b64.decode(e));
            return KeyFactory.getInstance("RSA").generatePublic(new RSAPublicKeySpec(modulus, exponent));
        }
        return null;
    }

    /** Map JWK curve names ("P-256") to Java standard names ("secp256r1"). */
    private static String mapCurve(String crv) {
        return switch (crv) {
            case "P-256" -> "secp256r1";
            case "P-384" -> "secp384r1";
            case "P-521" -> "secp521r1";
            default -> crv;
        };
    }

    /** Total cached keys (for /api/auth/jwt-debug to show). */
    public Map<String, String> snapshot() {
        java.util.LinkedHashMap<String, String> out = new java.util.LinkedHashMap<>();
        keys.forEach((kid, pk) -> out.put(kid, pk.getAlgorithm()));
        return out;
    }
}
