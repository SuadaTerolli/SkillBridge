package com.skillbridge.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.web.filter.CorsFilter;

// Allows the React Native frontend to make HTTP requests to this backend.
// Without this, browsers and mobile HTTP clients block cross-origin requests.
@Configuration
public class CorsConfig {

    @Bean
    public CorsFilter corsFilter() {
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowCredentials(true);
        config.addAllowedOriginPattern("http://localhost:*");        // local dev (covers :3000, :8080, :19006 etc.)
        config.addAllowedOriginPattern("http://127.0.0.1:*");
        config.addAllowedOriginPattern("https://*.skillbridge.com"); // production
        config.addAllowedOriginPattern("https://*.run.app");         // Cloud Run frontend deploys
        config.addAllowedOriginPattern("exp://*");                   // Expo Go on device
        config.addAllowedOriginPattern("http://192.168.*");          // home Wi-Fi (e.g. 192.168.1.x)
        config.addAllowedOriginPattern("http://10.*");               // many enterprise / hotspot ranges
        // Apple Personal Hotspot, mobile-tether ranges, and most
        // mobile carrier NATs hand out addresses in 172.16/12
        // (172.16.0.0 – 172.31.255.255 — the RFC 1918 mid-range
        // private block). The user's phone screenshot shows
        // 172.20.10.2 which is exactly an iPhone hotspot IP — without
        // this pattern the browser blocks the response to
        // /api/signup/confirm and the email-confirm page falls into
        // the "Let's try that again" failure card.
        config.addAllowedOriginPattern("http://172.*");
        // Link-local addresses (169.254/16) — used when DHCP fails;
        // adding this so the dev box stays reachable even on a wonky
        // network without having to tweak CORS each time.
        config.addAllowedOriginPattern("http://169.254.*");
        config.addAllowedHeader("*");
        config.addAllowedMethod("*");
        // Browsers strip Authorization from custom JS code unless we explicitly
        // expose it — we don't actually need it back, but exposing common
        // headers makes debugging far easier.
        config.addExposedHeader("Authorization");
        config.addExposedHeader("Content-Disposition");
        config.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", config);

        return new CorsFilter(source);
    }
}
