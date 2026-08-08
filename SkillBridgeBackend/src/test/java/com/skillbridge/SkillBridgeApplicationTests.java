package com.skillbridge;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

@SpringBootTest
@TestPropertySource(properties = {
    "spring.datasource.url=jdbc:h2:mem:testdb;DB_CLOSE_DELAY=-1;MODE=PostgreSQL;NON_KEYWORDS=VALUE",
    "spring.datasource.driver-class-name=org.h2.Driver",
    "spring.datasource.username=sa",
    "spring.datasource.password=",
    "spring.jpa.database-platform=org.hibernate.dialect.H2Dialect",
    "spring.jpa.hibernate.ddl-auto=create-drop",
    "spring.jpa.show-sql=false",
    "supabase.jwt.secret=test-jwt-secret-that-is-long-enough-for-hmac-sha256-algorithm",
    "supabase.url=https://test.supabase.co",
    "supabase.service-role-key=test-service-role-key",
    "firebase.service-account-path=test-firebase-not-a-real-file.json",
    "openai.api-key=test-openai-key",
    "openai.model=gpt-4o-mini",
    "paypal.client-id=test-paypal-client-id",
    "paypal.client-secret=test-paypal-secret",
    "paypal.mode=sandbox",
    "google.maps.api-key=test-maps-key"
})
class SkillBridgeApplicationTests {
    @Test
    void contextLoads() {
    }
}
