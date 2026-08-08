package com.skillbridge.exception;

/// Thrown when a request conflicts with existing data (duplicate).
/// Results in HTTP 409 Conflict.

public class ConflictException extends RuntimeException {
    public ConflictException(String message) {
        super(message);
    }
}
