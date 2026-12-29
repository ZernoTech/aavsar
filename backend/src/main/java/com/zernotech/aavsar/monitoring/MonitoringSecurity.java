package com.zernotech.aavsar.monitoring;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;

@Configuration(proxyBeanMethods = false)
@Profile({"runtime", "platform"})
@EnableScheduling
class MonitoringSecurity {
    // Probes must work even if a caller has a workspace cookie and the session DB is down.
    @Bean
    @Order(1)
    SecurityFilterChain monitoring(HttpSecurity http,
            @Value("${AAVSAR_METRICS_TOKEN:}") String token) throws Exception {
        if (!token.isEmpty() && !token.matches("[A-Za-z0-9_-]{32,128}")) {
            throw new IllegalStateException("Use a 32–128 character base64url monitoring token without padding");
        }
        byte[] expected = ("Bearer " + token).getBytes(StandardCharsets.UTF_8);
        return http.securityMatcher("/actuator/**", "/api/health")
            .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .requestCache(c -> c.disable())
            .authorizeHttpRequests(a -> a
                .requestMatchers(HttpMethod.GET, "/api/health", "/actuator/health/liveness",
                    "/actuator/health/readiness").permitAll()
                .requestMatchers(HttpMethod.GET, "/actuator/prometheus").access((auth, context) -> {
                    String header = context.getRequest().getHeader("Authorization");
                    return new AuthorizationDecision(!token.isEmpty() && header != null &&
                        MessageDigest.isEqual(expected, header.getBytes(StandardCharsets.UTF_8)));
                })
                .anyRequest().denyAll())
            .build();
    }
}
