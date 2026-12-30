package com.zernotech.aavsar.auth;

import com.zernotech.aavsar.DeploymentGuard;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.crypto.password.Pbkdf2PasswordEncoder;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;

@Configuration(proxyBeanMethods = false)
@Profile("platform")
class PlatformSecurity {
    PlatformSecurity(JdbcTemplate db, Environment env) {
        if (env.getActiveProfiles().length != 1 || !Boolean.TRUE.equals(db.queryForObject("""
            SELECT current_user='aavsar_platform' AND session_user=current_user
              AND has_function_privilege('public.platform_businesses()', 'EXECUTE')
              AND NOT EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace
                AND relkind IN ('r','p') AND (has_any_column_privilege(oid,'SELECT,INSERT,UPDATE,REFERENCES')
                OR has_table_privilege(oid,'DELETE,TRUNCATE,TRIGGER')))
            """, Boolean.class))) {
            throw new IllegalStateException("Platform requires an isolated profile and function-only database login");
        }
    }

    @Bean
    InMemoryUserDetailsManager operator(Environment env) {
        String secret = env.getRequiredProperty("ZERNO_SECRET");
        boolean localLogin = DeploymentGuard.local(env) && "true".equals(env.getProperty("ZERNO_LOCAL_LOGIN"))
                && "127.0.0.1".equals(env.getProperty("server.address"));
        if (secret.isBlank() || secret.length() < (localLogin ? 8 : 24)) throw new IllegalStateException("Set a strong platform secret");
        var encoder = Pbkdf2PasswordEncoder.defaultsForSpringSecurity_v5_8();
        String name = DeploymentGuard.local(env) ? "zerno" : env.getRequiredProperty("ZERNO_OPERATOR");
        return new InMemoryUserDetailsManager(User.withUsername(name)
                .password("{pbkdf2@SpringSecurity_v5_8}" + encoder.encode(secret)).roles("PLATFORM").build());
    }

    @Bean
    SecurityFilterChain platformSecurityFilterChain(HttpSecurity http, AuthenticationLimits limits, Environment env) throws Exception {
        if (!DeploymentGuard.local(env)) {
            http.addFilterBefore(new OperatorCertificateFilter(env.getRequiredProperty("ZERNO_OPERATOR_CERT_SHA256")),
                    org.springframework.security.web.context.SecurityContextHolderFilter.class);
        }
        http.addFilterBefore(limits.passwordFilter("/login", true),
            org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter.class);
        var success = new org.springframework.security.web.authentication.SimpleUrlAuthenticationSuccessHandler("/platform.html");
        success.setAlwaysUseDefaultTargetUrl(true);
        return http.authorizeHttpRequests(a -> a.dispatcherTypeMatchers(jakarta.servlet.DispatcherType.ERROR).permitAll()
                .requestMatchers("/", "/platform.html","/platform/**")
                    .hasRole("PLATFORM").anyRequest().denyAll())
            .formLogin(f -> f.successHandler((req,res,auth) -> {
                limits.passwordAccepted(req);
                success.onAuthenticationSuccess(req,res,auth);
            }).permitAll())
                .logout(l -> l.logoutSuccessUrl("/login?logout").permitAll()).build();
    }
}
