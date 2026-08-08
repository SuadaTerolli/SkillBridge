package com.skillbridge.config;

import com.fasterxml.jackson.core.StreamReadConstraints;
import org.springframework.boot.autoconfigure.jackson.Jackson2ObjectMapperBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Bumps Jackson's per-string parsing cap so the inline base64 file uploads
 * accepted by {@code POST /api/signup/start} (student-card photo, CV,
 * avatar) don't get rejected by the parser before our controller ever
 * sees them.
 *
 * <p>Jackson 2.15+ introduced {@link StreamReadConstraints} with a
 * default {@code maxStringLength} of 5 MB; Jackson 2.16+ raised it to
 * 20 MB. With our 50 MB multipart cap, a user could still upload a
 * ~37 MB file (which base64-encodes to ~50 MB) and have Jackson silently
 * truncate or throw before any of our code runs. Raising the cap to
 * 80 MB matches the {@code server.tomcat.max-swallow-size} / multipart
 * limits in application.properties — Jackson can never be the smaller
 * of the three bottlenecks.
 *
 * <p>This is the ONLY safe place to bump it on Spring Boot 3.4: there is
 * no application.properties key that maps to {@code StreamReadConstraints}
 * — the only supported way is to build the {@code JsonFactory} ourselves
 * via this customizer.
 */
@Configuration
public class JacksonConfig {

    /** Matches the 60 MB multipart limit + a small overhead margin. */
    private static final int MAX_STRING_LEN = 80 * 1024 * 1024;

    @Bean
    public Jackson2ObjectMapperBuilderCustomizer largeStringJacksonCustomizer() {
        return builder -> builder.postConfigurer(mapper ->
            mapper.getFactory().setStreamReadConstraints(
                StreamReadConstraints.builder()
                    .maxStringLength(MAX_STRING_LEN)
                    .build()));
    }
}
