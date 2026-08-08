package com.skillbridge.model;

public enum NotificationType {
    ACCOUNT_APPROVED,
    ACCOUNT_REJECTED,
    JOB_APPLICATION_RECEIVED,
    JOB_APPLICATION_ACCEPTED,
    JOB_APPLICATION_REJECTED,
    JOB_REQUEST_RECEIVED,
    JOB_REQUEST_ACCEPTED,
    JOB_REQUEST_REJECTED,
    JOB_COMPLETED,
    NEW_REVIEW,
    NEW_REPORT,
    STUDENT_EXPIRING,
    SUBSCRIPTION_EXPIRING,
    SUBSCRIPTION_CANCELLED,
    PAYMENT_SUCCESS,
    PAYMENT_FAILED,
    NEW_STUDENT_SIGNUP,
    NEW_SKILL_SUBMISSION;

    public boolean isLocked() {
        return switch (this) {
            case ACCOUNT_APPROVED, ACCOUNT_REJECTED,
                 PAYMENT_SUCCESS, PAYMENT_FAILED -> true;
            default -> false;
        };
    }
}
