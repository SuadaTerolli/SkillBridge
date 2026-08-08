package com.skillbridge.config;

import com.skillbridge.security.JwtAuthFilter;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

// Defines which endpoints require a valid Supabase JWT and which are public.
// Sessions are stateless — no cookies, no server-side session storage.
@Configuration
@EnableWebSecurity
public class SecurityConfig {

    private final JwtAuthFilter jwtAuthFilter;

    public SecurityConfig(JwtAuthFilter jwtAuthFilter) {
        this.jwtAuthFilter = jwtAuthFilter;
    }

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http
                .csrf(csrf -> csrf.disable())
                // Cooperate with the CorsFilter @Bean (CorsConfig). Without this,
                // Spring Security still enforces auth on the OPTIONS preflight,
                // which the browser sends before any cross-origin POST with a
                // JSON body. That manifests in the frontend as "Load failed".
                .cors(org.springframework.security.config.Customizer.withDefaults())
                .sessionManagement(session ->
                        session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                // Return 401 with a JSON body that explains *why* (JWT signature
                // wrong, token expired, missing token, etc.) so the frontend
                // can show the user something actionable.
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint((request, response, authException) -> {
                            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                            response.setContentType("application/json");
                            String reason = (String) request.getAttribute("jwtFailureReason");
                            String authHeader = request.getHeader("Authorization");
                            String hint;
                            if (authHeader == null || authHeader.isBlank()) {
                                hint = "No Authorization header sent. The frontend must include " +
                                       "`Authorization: Bearer <token>` after sign-in.";
                            } else if (reason != null) {
                                if (reason.toLowerCase().contains("signature")) {
                                    hint = "JWT signature verification FAILED. The most common cause " +
                                           "is that supabase.jwt.secret in your backend .env doesn't " +
                                           "match the JWT secret of the Supabase project the user " +
                                           "signed in to. Check Supabase Dashboard → Settings → API " +
                                           "→ JWT Settings → JWT Secret, and copy that exact value " +
                                           "into SUPABASE_JWT_SECRET.";
                                } else if (reason.toLowerCase().contains("expired")) {
                                    hint = "JWT expired. Sign in again to get a fresh token.";
                                } else {
                                    hint = "JWT could not be validated: " + reason;
                                }
                            } else {
                                hint = "Authorization header present but no validation result was " +
                                       "recorded — the token may be malformed.";
                            }
                            String body = String.format(
                                "{\"error\":\"Unauthorized\",\"reason\":%s,\"hint\":%s}",
                                jsonString(reason),
                                jsonString(hint)
                            );
                            response.getWriter().write(body);
                        })
                )
                .authorizeHttpRequests(auth -> auth
                        // CORS preflight must always pass — the browser sends an
                        // OPTIONS request before any cross-origin POST with JSON;
                        // without this allow rule it fails with "Load failed".
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        // Public read-only endpoints — no login needed to browse.
                        // IMPORTANT: do NOT use `/api/businesses/**`, `/api/jobs/**`,
                        // or `/api/skills/**` here. Those wildcards would also match
                        // authenticated /me, /my, /my-applications, /my-jobs,
                        // /{id}/applications endpoints, which all need a JWT — letting
                        // them through would let an anonymous request reach the
                        // controller and crash on (UUID) authentication.getPrincipal().
                        .requestMatchers(HttpMethod.GET, "/api/jobs").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/jobs/{id:[0-9a-fA-F-]+}").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/businesses").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/businesses/*/public").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/skills").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/students/*/public").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/other-users/*/public").permitAll()
                        // Public review listings for a given reviewee. Frontend
                        // /reviews/[type]/[id] is reachable from guest views
                        // (see app/guest/businesses/[id].tsx) so this endpoint
                        // has to be readable without auth — otherwise the
                        // page silently shows an empty list even though the
                        // count chip says non-zero. The list returned only
                        // contains public review fields (reviewer name,
                        // avatar, stars, comment), no PII.
                        .requestMatchers(HttpMethod.GET, "/api/reviews/user/*/*").permitAll()
                        // Guest search — public listings filtered by ProfileVisibility.
                        .requestMatchers(HttpMethod.GET, "/api/students/public").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/other-users/public").permitAll()
                        // Profile creation — requires a valid JWT (Supabase issues one on signUp)
                        .requestMatchers(HttpMethod.POST, "/api/students").authenticated()
                        .requestMatchers(HttpMethod.POST, "/api/businesses").authenticated()
                        .requestMatchers(HttpMethod.POST, "/api/other-users").authenticated()
                        // Auth helper — resolves user type + status from JWT (used immediately after login)
                        .requestMatchers(HttpMethod.GET, "/api/auth/me").authenticated()
                        // Stash pending registration into auth.users.user_metadata after email confirmation
                        .requestMatchers(HttpMethod.POST, "/api/auth/finalize").authenticated()
                        // Admin bootstrap — open by design so a person inserted into the
                        // admins table can finish creating their Supabase auth login.
                        .requestMatchers(HttpMethod.POST, "/api/auth/admin-bootstrap").permitAll()
                        // Forgot password — open: a user who can't sign in obviously
                        // can't supply a JWT yet.
                        .requestMatchers(HttpMethod.POST, "/api/auth/forgot-password").permitAll()
                        // Email existence probe — called by the
                        // unauthenticated signup + sign-in forms so
                        // they can show inline "already taken" /
                        // "no account — sign up" feedback without
                        // submitting the whole form.
                        .requestMatchers(HttpMethod.GET, "/api/auth/check-email").permitAll()
                        // JWT debugging — public diagnostic that reports why a
                        // given token can't be validated. Useful for "sign-in
                        // succeeds with Supabase but /me returns 401".
                        .requestMatchers(HttpMethod.POST, "/api/auth/jwt-debug").permitAll()
                        // Diagnostic endpoint — public READ that helps debug
                        // "why can't I sign in" without exposing any secrets.
                        .requestMatchers(HttpMethod.GET, "/api/auth/diagnose").permitAll()
                        // Email deliverability test — public so you can run it
                        // before signing up (e.g. with curl).
                        .requestMatchers(HttpMethod.POST, "/api/auth/send-test-email").permitAll()
                        // Pay-first signup endpoints — the user has no auth account yet,
                        // so these MUST be public. Token-based: every endpoint takes the
                        // signup token returned by /api/signup/start.
                        .requestMatchers(HttpMethod.POST, "/api/signup/**").permitAll()
                        .requestMatchers(HttpMethod.GET,  "/api/signup/**").permitAll()
                        // Swagger UI — useful during development
                        .requestMatchers("/swagger-ui/**", "/v3/api-docs/**", "/swagger-ui.html").permitAll()
                        // Everything else requires a valid JWT
                        .anyRequest().authenticated()
                )
                .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }

    @Bean
    public UserDetailsService userDetailsService() {
        return username -> {
            throw new UsernameNotFoundException("Username/password auth not used");
        };
    }

    /** JSON-encode a value (or null → "null") for the 401 body. Avoids pulling in Jackson here. */
    private static String jsonString(String s) {
        if (s == null) return "null";
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> {
                    if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
                    else sb.append(c);
                }
            }
        }
        sb.append('"');
        return sb.toString();
    }
}
