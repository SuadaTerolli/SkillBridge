package com.skillbridge.exception;

/// Thrown when a user attempts an action they don't have permission for.
/// Results in HTTP 403 Forbidden.

public class ForbiddenException extends RuntimeException {
    public ForbiddenException(String message) {
        super(message);
    }
}
