package com.skillbridge.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;
import java.util.UUID;

/**
 * JWT Authentication Filter — runs on EVERY request before your controllers.
 *
 * HOW IT WORKS:
 * 1. Checks if the request has an "Authorization: Bearer <token>" header
 * 2. If no header -> skips authentication (request continues as anonymous)
 * 3. If header exists -> validates the JWT using JwtUtil
 * 4. If valid -> puts the user's UUID into Spring Security's context
 *    so your controllers can access it via SecurityContextHolder
 * 5. If invalid -> skips authentication (SecurityConfig will block the request
 *    if the endpoint requires authentication)
 *
 * This filter is registered in SecurityConfig with:
 *   .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class)
 *
 * HOW CONTROLLERS GET THE USER ID:
 *   UUID userId = (UUID) SecurityContextHolder.getContext().getAuthentication().getPrincipal();
 */

@Component
public class JwtAuthFilter extends OncePerRequestFilter {

    private final JwtUtil jwtUtil;

    /**
     * Constructor injection — Spring autowires JwtUtil automatically.
     */
    public JwtAuthFilter(JwtUtil jwtUtil) {
        this.jwtUtil = jwtUtil;
    }

    /**
     * Main filter logic — called once per request.
     *
     * The flow:
     * - Extract "Authorization" header
     * - If missing or doesn't start with "Bearer " → skip (anonymous request)
     * - Extract the token (everything after "Bearer ")
     * - Validate the token with JwtUtil
     * - If valid → create an Authentication object with the user's UUID
     *   and set it in the SecurityContext
     * - Always call filterChain.doFilter() to continue the request
     */
    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {

        // Step 1: Get the Authorization header
        String authHeader = request.getHeader("Authorization");

        // Step 2: If no Bearer token, skip authentication and continue
        // Public endpoints (like GET /api/jobs) will still work without a token
        if (authHeader == null || !authHeader.startsWith("Bearer ")) {
            filterChain.doFilter(request, response);
            return;
        }

        // Step 3: Extract the JWT (remove "Bearer " prefix)
        String token = authHeader.substring(7);

        // Step 4: Validate and authenticate
        if (jwtUtil.isTokenValid(token)) {
            // Extract the user's UUID from the "sub" claim
            UUID userId = jwtUtil.extractUserId(token);

            // Create a Spring Security authentication token
            // - principal = userId (UUID) — this is what controllers access
            // - credentials = null (not needed, JWT already verified)
            // - authorities = empty list (we check permissions manually via Admin table)
            UsernamePasswordAuthenticationToken authentication =
                    new UsernamePasswordAuthenticationToken(userId, null, List.of());

            // Store in SecurityContext so controllers can access it
            SecurityContextHolder.getContext().setAuthentication(authentication);
        } else {
            // Stash the reason on the request so the entry point can echo it
            // in the 401 body — saves the user (and us) from guessing whether
            // the JWT secret is wrong, the token is expired, etc.
            String reason = JwtUtil.lastFailureReason();
            if (reason != null) {
                request.setAttribute("jwtFailureReason", reason);
            }
        }

        // Step 5: Always continue the filter chain
        filterChain.doFilter(request, response);
    }
}
