package com.zernotech.aavsar;

import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import static org.junit.jupiter.api.Assertions.*;

class DeploymentGuardTests {
    private MockEnvironment settings(String profile) {
        var env = new MockEnvironment()
                .withProperty("server.address","127.0.0.1")
                .withProperty("spring.datasource.username","aavsar_" + profile)
                .withProperty("spring.datasource.password","synthetic")
                .withProperty("spring.datasource.url","jdbc:postgresql://127.0.0.1:54321/aavsar_db")
                .withProperty("spring.flyway.enabled","false")
                .withProperty("spring.sql.init.mode","never")
                .withProperty("spring.jpa.hibernate.ddl-auto","validate")
                .withProperty("server.forward-headers-strategy","none")
                .withProperty("server.ssl.enabled","true")
                .withProperty("server.ssl.key-store","test.p12")
                .withProperty("server.servlet.session.cookie.secure","true")
                .withProperty("server.servlet.session.cookie.http-only","true")
                .withProperty("server.servlet.session.cookie.same-site",profile.equals("platform")?"strict":"lax")
                .withProperty("server.servlet.session.tracking-modes","cookie");
        if ("platform".equals(profile)) {
            env.withProperty("ZERNO_OPERATOR","operator.sandbox")
               .withProperty("server.ssl.client-auth","need")
               .withProperty("server.ssl.trust-store","clients.p12")
               .withProperty("ZERNO_OPERATOR_CERT_SHA256","b".repeat(64));
        }
        env.setActiveProfiles(profile);
        return env;
    }

    @Test void releasedArchivesNeverAcceptLocalModeAndRehearsalsNeverRunAsHosted() {
        var env = settings("runtime");
        assertDoesNotThrow(() -> DeploymentGuard.validate(env,false,false));
        assertThrows(IllegalStateException.class, () -> DeploymentGuard.validate(env,false,true));
        env.withProperty("AAVSAR_DEPLOYMENT","local").withProperty("ZERNO_MAIL_MODE","preview");
        assertThrows(IllegalStateException.class, () -> DeploymentGuard.validate(env,false,false));
        assertDoesNotThrow(() -> DeploymentGuard.validate(env,false,true));
        assertDoesNotThrow(() -> DeploymentGuard.validate(env,true,false));
        env.withProperty("server.address","0.0.0.0");
        assertThrows(IllegalStateException.class, () -> DeploymentGuard.validate(env,true,false));
    }

    @Test void missingOrMixedRolesAreRejected() {
        var env = settings("runtime");
        env.setActiveProfiles();
        assertThrows(IllegalStateException.class, () -> DeploymentGuard.validate(env));
        env.setActiveProfiles("runtime","platform");
        assertThrows(IllegalStateException.class, () -> DeploymentGuard.validate(env));
        env.setActiveProfiles("migration");
        assertThrows(IllegalStateException.class, () -> DeploymentGuard.validate(env));
    }

    @Test void publicOrFixtureSettingsAreRejectedForEitherService() {
        for (String role : new String[]{"runtime","platform"}) {
            Map.ofEntries(
                Map.entry("AAVSAR_DEPLOYMENT","typo"),
                Map.entry("spring.flyway.enabled","true"),
                Map.entry("spring.sql.init.mode","always"),
                Map.entry("spring.main.lazy-initialization","true"),
                Map.entry("spring.datasource.jndi-name","jdbc/test"),
                Map.entry("spring.datasource.hikari.jdbc-url","jdbc:postgresql://example.test/aavsar_db"),
                Map.entry("spring.datasource.hikari.username","postgres"),
                Map.entry("spring.datasource.username","postgres"),
                Map.entry("spring.datasource.password"," "),
                Map.entry("spring.datasource.url","jdbc:postgresql://example.test/aavsar_db"),
                Map.entry("spring.jpa.hibernate.ddl-auto","update"),
                Map.entry("server.address","0.0.0.0"),
                Map.entry("server.ssl.enabled","false"),
                Map.entry("server.ssl.key-store",""),
                Map.entry("server.forward-headers-strategy","framework"),
                Map.entry("server.servlet.session.cookie.secure","false"),
                Map.entry("server.servlet.session.cookie.http-only","false"),
                Map.entry("server.servlet.session.cookie.same-site","none"),
                Map.entry("server.servlet.session.cookie.domain","example.test"),
                Map.entry("server.servlet.session.tracking-modes","url"),
                Map.entry("server.servlet.session.persistent","true"),
                Map.entry("AAVSAR_BACKUP_SECRET","forbidden"),
                Map.entry("AAVSAR_RECOVERY","forbidden"),
                Map.entry("PGPASSWORD","forbidden"),
                Map.entry("HEALTHCHECKS_PING_URL","forbidden"),
                Map.entry("management.server.port","9001"),
                Map.entry("ZERNO_LOCAL_LOGIN","true"),
                Map.entry("ZERNO_MAIL_MODE","preview"),
                Map.entry("AAVSAR_TEST_FIXTURES","true"),
                Map.entry("AAVSAR_PLATFORM_FIXTURES","true"),
                Map.entry("AAVSAR_CONCURRENT_FIXTURES","true"),
                Map.entry("AAVSAR_PERFORMANCE_FIXTURES","true"),
                Map.entry("AAVSAR_STAGE_OPERATOR","present")
            ).forEach((key,value) -> assertThrows(IllegalStateException.class,
                    () -> DeploymentGuard.validate(settings(role).withProperty(key,value)), key));
        }
    }

    @Test void platformRequiresIndividualIdentityAndMutualTls() {
        assertDoesNotThrow(() -> DeploymentGuard.validate(settings("platform")));
        Map.of("ZERNO_OPERATOR","zerno", "server.ssl.client-auth","want",
                "server.ssl.trust-store","", "ZERNO_OPERATOR_CERT_SHA256","bad")
            .forEach((key,value) -> assertThrows(IllegalStateException.class,
                    () -> DeploymentGuard.validate(settings("platform").withProperty(key,value)),key));
    }

    @Test void hostedMailRequiresHttpsOriginWithoutUserInfo() {
        var env = settings("platform").withProperty("ZERNO_MAIL_MODE","smtp");
        for (String origin : new String[]{"http://127.0.0.1:5173/","https://person@example.test","invalid url"}) {
            env.withProperty("ZERNO_MAIL_OWNER_URL",origin);
            assertThrows(IllegalStateException.class, () -> DeploymentGuard.validate(env));
        }
        env.withProperty("ZERNO_MAIL_OWNER_URL","https://owner.example.test/");
        assertDoesNotThrow(() -> DeploymentGuard.validate(env));
    }
}
