package com.skillbridge;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * SkillBridge Backend Application
 *
 * Entry point for the Spring Boot application.
 * Connects students/other users with businesses for internships and small jobs.
 *
 * Tech stack:
 *   - Java 22 + Spring Boot 3
 *   - PostgreSQL via Supabase (all auth handled by Supabase auth.users)
 *   - JPA/Hibernate for database access (ddl-auto=update creates tables from entities)
 *   - Spring Security validates Supabase JWT tokens on every request
 *   - (Firebase / FCM push notifications removed — in-app only)
 *   - OpenAI API for AI-powered job recommendations
 *   - PayPal REST API for subscription payments
 *   - OpenPDF for job history PDF export
 */

@SpringBootApplication
@EnableScheduling  // enables the @Scheduled task in SubscriptionExpiryScheduler
@EnableAsync       // enables @Async in EmailService (sends emails in background thread)
public class SkillBridgeApplication {
    public static void main(String[] args) {
        SpringApplication.run(SkillBridgeApplication.class, args);
    }
}