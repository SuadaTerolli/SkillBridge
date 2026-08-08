package com.skillbridge.exception;

/// Thrown when a requested resource does not exist in the database.
/// Results in HTTP 404 Not Found.

public class NotFoundException extends RuntimeException {
    public NotFoundException(String message) {
        super(message);
    }
}
