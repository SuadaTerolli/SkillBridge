package com.skillbridge.exception;

/// Thrown when the request is malformed or business rules are violated.
/// Results in HTTP 400 Bad Request.

public class BadRequestException extends RuntimeException {
    public BadRequestException(String message) {
        super(message);
    }
}
