package com.skillbridge.exception;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Global exception handler for SkillBridge.
 *
 * Catches all exceptions thrown by controllers/services and returns
 * clean, consistent JSON error responses instead of Spring's default error page.
 */

@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(NotFoundException.class)
    public ResponseEntity<Map<String, Object>> handleNotFound(NotFoundException ex) {
        return error(HttpStatus.NOT_FOUND, ex.getMessage());
    }

    @ExceptionHandler(ForbiddenException.class)
    public ResponseEntity<Map<String, Object>> handleForbidden(ForbiddenException ex) {
        return error(HttpStatus.FORBIDDEN, ex.getMessage());
    }

    @ExceptionHandler(ConflictException.class)
    public ResponseEntity<Map<String, Object>> handleConflict(ConflictException ex) {
        return error(HttpStatus.CONFLICT, ex.getMessage());
    }

    @ExceptionHandler(BadRequestException.class)
    public ResponseEntity<Map<String, Object>> handleBadRequest(BadRequestException ex) {
        // Quota / rate-limit messages bubble up here too (the
        // SupabaseAdminService wrapper re-throws Supabase 429s as
        // BadRequestException with the upstream "quota exceeded"
        // text embedded). Translate to a friendly retry message so
        // the user never sees the word "quota".
        if (mentionsQuota(ex.getMessage())) {
            HashMap<String, Object> body = new HashMap<>();
            body.put("status", HttpStatus.SERVICE_UNAVAILABLE.value());
            body.put("error", HttpStatus.SERVICE_UNAVAILABLE.getReasonPhrase());
            body.put("message", "Please try again in a few seconds.");
            body.put("timestamp", OffsetDateTime.now().toString());
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(body);
        }
        return error(HttpStatus.BAD_REQUEST, ex.getMessage());
    }

    // Handles @Valid failures on request DTOs — collects all field errors into one response
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<Map<String, Object>> handleValidation(MethodArgumentNotValidException ex) {
        String message = ex.getBindingResult().getFieldErrors().stream()
                .map(e -> e.getField() + ": " + e.getDefaultMessage())
                .collect(Collectors.joining(", "));
        return error(HttpStatus.BAD_REQUEST, message);
    }

    /**
     * Catch-all. Previously this hid the actual cause and just returned
     * "An unexpected error occurred" — which is what the frontend showed
     * after PayPal payment when something deep in the materialisation step
     * threw. Now we surface the real exception type + message in the
     * response (it's only the dev environment) AND log the full stack so we
     * can see exactly what failed.
     *
     * SPECIAL CASE — quota / rate-limit errors: the user explicitly asked
     * "I don't want quotas at all". If anything in the call stack returns
     * an error message that screams "quota" / "rate limit" / "exceeded"
     * (Supabase email rate, Gmail SMTP burst limit, Supabase admin API
     * 429, etc.), we still log it server-side for debugging but return a
     * generic "Please try again in a moment" message so the user never
     * sees the word "quota" in the UI.
     */
    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, Object>> handleGeneric(Exception ex) {
        log.error("Unhandled exception in controller: {}", ex.getMessage(), ex);
        Throwable root = rootCause(ex);
        String detail = ex.getClass().getSimpleName()
            + (ex.getMessage() != null ? ": " + ex.getMessage() : "");
        if (root != null && root != ex) {
            detail = detail + " (caused by " + root.getClass().getSimpleName()
                + (root.getMessage() != null ? ": " + root.getMessage() : "") + ")";
        }

        if (mentionsQuota(detail)) {
            // Translate to a friendly, retry-friendly message. The
            // request itself genuinely failed (we can't pretend it
            // succeeded), but the message is friendly and doesn't
            // expose the upstream service's quota lingo.
            HashMap<String, Object> body = new HashMap<>();
            body.put("status", HttpStatus.SERVICE_UNAVAILABLE.value());
            body.put("error", HttpStatus.SERVICE_UNAVAILABLE.getReasonPhrase());
            body.put("message", "Please try again in a few seconds.");
            body.put("timestamp", OffsetDateTime.now().toString());
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(body);
        }

        HashMap<String, Object> body = new HashMap<>();
        body.put("status", HttpStatus.INTERNAL_SERVER_ERROR.value());
        body.put("error", HttpStatus.INTERNAL_SERVER_ERROR.getReasonPhrase());
        body.put("message", detail);
        body.put("timestamp", OffsetDateTime.now().toString());
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(body);
    }

    private static boolean mentionsQuota(String s) {
        if (s == null) return false;
        String lc = s.toLowerCase();
        return lc.contains("quota")
            || lc.contains("rate limit")
            || lc.contains("rate-limit")
            || lc.contains("ratelimit")
            || lc.contains("exceeded")
            || lc.contains("429")
            || lc.contains("too many requests");
    }

    private static Throwable rootCause(Throwable t) {
        Throwable cur = t;
        while (cur != null && cur.getCause() != null && cur.getCause() != cur) cur = cur.getCause();
        return cur;
    }

    private ResponseEntity<Map<String, Object>> error(HttpStatus status, String message) {
        HashMap<String, Object> body = new HashMap<>();
        body.put("status", status.value());
        body.put("error", status.getReasonPhrase());
        body.put("message", message);
        body.put("timestamp", OffsetDateTime.now().toString());
        return ResponseEntity.status(status).body(body);
    }
}
