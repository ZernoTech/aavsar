package com.zernotech.aavsar;

import java.net.URI;
import java.util.List;
import org.springframework.core.env.Environment;

/** Checked before bean creation, including data sources and Flyway. */
public final class DeploymentGuard {
    private DeploymentGuard() {}

    public static boolean local(Environment env) {
        return "local".equals(env.getProperty("AAVSAR_DEPLOYMENT"));
    }

    static void validate(Environment env) {
        var type = DeploymentGuard.class;
        boolean exploded = "file".equals(type.getResource("DeploymentGuard.class").getProtocol());
        boolean rehearsal = type.getResource("/aavsar-rehearsal-only") != null;
        validate(env, exploded, rehearsal);
    }

    static void validate(Environment env, boolean exploded, boolean rehearsal) {
        String[] profiles = env.getActiveProfiles();
        require(profiles.length == 1 && List.of("runtime","platform").contains(profiles[0]),
                "Select exactly one serving profile: runtime or platform");
        String role = profiles[0];
        require("127.0.0.1".equals(env.getProperty("server.address")), "Bind services to loopback");
        require(("aavsar_" + role).equals(env.getProperty("spring.datasource.username")),
                "Use the restricted database login for this service");
        require("false".equals(env.getProperty("spring.flyway.enabled"))
                && "never".equals(env.getProperty("spring.sql.init.mode"))
                && List.of("none", "validate").contains(env.getProperty("spring.jpa.hibernate.ddl-auto", "")),
                "Serving processes cannot run migrations or modify the schema");
        if (local(env)) {
            require(exploded || rehearsal, "Release archives cannot enter local mode");
            return;
        }
        require("hosted".equals(env.getProperty("AAVSAR_DEPLOYMENT", "hosted")) && !rehearsal,
                "Invalid deployment mode or rehearsal artifact");
        require("false".equals(env.getProperty("spring.main.lazy-initialization","false"))
                && !env.containsProperty("spring.datasource.jndi-name")
                && !env.containsProperty("spring.datasource.hikari.jdbc-url")
                && !env.containsProperty("spring.datasource.hikari.username")
                && env.getRequiredProperty("spring.datasource.url")
                        .matches("jdbc:postgresql://127\\.0\\.0\\.1:[0-9]{1,5}/aavsar_db")
                && !env.getRequiredProperty("spring.datasource.password").isBlank(),
                "Configure the private local database and a service password");
        require("true".equals(env.getProperty("server.ssl.enabled"))
                && !env.getProperty("server.ssl.key-store", "").isBlank()
                && "none".equals(env.getProperty("server.forward-headers-strategy"))
                && "true".equals(env.getProperty("server.servlet.session.cookie.secure"))
                && "true".equals(env.getProperty("server.servlet.session.cookie.http-only"))
                && ("platform".equals(role) ? "strict" : "lax").equals(env.getProperty("server.servlet.session.cookie.same-site"))
                && "cookie".equals(env.getProperty("server.servlet.session.tracking-modes"))
                && "false".equals(env.getProperty("server.servlet.session.persistent","false"))
                && !env.containsProperty("server.servlet.session.cookie.domain")
                && !env.containsProperty("management.server.port"),
                "Require direct HTTPS, a single listener and secure host-only session cookies");
        require(!env.containsProperty("ZERNO_LOCAL_LOGIN")
                && List.of("disabled","smtp").contains(env.getProperty("ZERNO_MAIL_MODE","disabled")),
                "Local login and preview mail cannot be used when hosted");
        for (String key : List.of("PGPASSWORD","PGPASSFILE","AAVSAR_BACKUP_SECRET","AAVSAR_RECOVERY",
                "AAVSAR_BACKUP_PASSWORD","AAVSAR_BACKUP_MONITOR","HEALTHCHECKS_PING_URL")) {
            require(!env.containsProperty(key), "Keep backup and recovery settings out of hosted services");
        }
        for (String flag : List.of("AAVSAR_TEST_FIXTURES","AAVSAR_PLATFORM_FIXTURES",
                "AAVSAR_CONCURRENT_FIXTURES","AAVSAR_PERFORMANCE_FIXTURES","AAVSAR_STAGE_OPERATOR")) {
            require(!env.containsProperty(flag), "Fixture configuration is forbidden when hosted");
        }
        if ("smtp".equals(env.getProperty("ZERNO_MAIL_MODE"))) {
            require(httpsOrigin(env.getProperty("ZERNO_MAIL_OWNER_URL", "")), "Require an HTTPS owner origin");
        }
        if ("platform".equals(role)) {
            String operator = env.getProperty("ZERNO_OPERATOR", "");
            require(operator.matches("[a-z][a-z0-9._-]{2,47}") && !"zerno".equals(operator),
                    "Provide a named platform operator");
            require("need".equals(env.getProperty("server.ssl.client-auth"))
                    && !env.getProperty("server.ssl.trust-store", "").isBlank()
                    && env.getProperty("ZERNO_OPERATOR_CERT_SHA256", "").matches("[a-fA-F0-9]{64}"),
                    "Require a client trust store and the named operator certificate fingerprint");
        }
    }

    private static boolean httpsOrigin(String input) {
        try {
            URI uri = URI.create(input);
            return "https".equals(uri.getScheme()) && uri.getHost() != null && uri.getUserInfo() == null
                    && uri.getQuery() == null && uri.getFragment() == null
                    && ("".equals(uri.getPath()) || "/".equals(uri.getPath()));
        } catch (IllegalArgumentException invalid) {
            return false;
        }
    }

    private static void require(boolean valid, String message) {
        if (!valid) throw new IllegalStateException(message);
    }
}
