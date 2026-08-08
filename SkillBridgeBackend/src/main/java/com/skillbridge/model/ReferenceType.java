package com.skillbridge.model;

public enum ReferenceType {
    JOB,
    APPLICATION,
    JOB_APPLICATION,   // alias used in service calls
    REQUEST,
    JOB_REQUEST,       // alias used in service calls
    REVIEW,
    REPORT,
    SUBSCRIPTION,
    STUDENT_ACCOUNT    // used for student expiry notifications
}
