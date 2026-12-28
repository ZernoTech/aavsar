package com.zernotech.aavsar.auth;

import java.security.Principal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.crypto.password.Pbkdf2PasswordEncoder;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Profile("platform")
class PlatformConsole {
    private final JdbcTemplate db;

    PlatformConsole(JdbcTemplate db, Environment env) {
        this.db = db;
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
        boolean localLogin = "true".equals(env.getProperty("ZERNO_LOCAL_LOGIN"))
                && "127.0.0.1".equals(env.getProperty("server.address"));
        if (secret.isBlank() || secret.length() < (localLogin ? 8 : 24)) throw new IllegalStateException("Set a strong platform secret");
        var encoder = Pbkdf2PasswordEncoder.defaultsForSpringSecurity_v5_8();
        return new InMemoryUserDetailsManager(User.withUsername("zerno")
                .password("{pbkdf2@SpringSecurity_v5_8}" + encoder.encode(secret)).roles("PLATFORM").build());
    }

    @Bean
    SecurityFilterChain platformSecurity(HttpSecurity http, AuthenticationLimits limits) throws Exception {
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

    @GetMapping("/")
    void home(jakarta.servlet.http.HttpServletResponse response) throws java.io.IOException {
        response.sendRedirect("/platform.html");
    }

    @GetMapping("/platform/session")
    Object session(CsrfToken token) {
        return java.util.Map.of("token",token.getToken(), "plans",
            new tools.jackson.databind.json.JsonMapper().readTree(db.queryForObject(
                    "select public.plan_catalog()::text",String.class)));
    }

    @GetMapping(value="/platform/businesses",produces="application/json")
    String businesses() {
        return db.queryForObject("select coalesce(json_agg(b), '[]')::text from public.platform_directory() b",String.class);
    }

    record Plan(@NotBlank @Size(max=60) String name, int months,
                @NotNull @jakarta.validation.constraints.Positive
                @jakarta.validation.constraints.Digits(integer=10,fraction=2) java.math.BigDecimal inr,
                @jakarta.validation.constraints.Positive Integer spaces,
                @jakarta.validation.constraints.Positive Integer staff) {}

    @PostMapping("/platform/plans")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void publish(@Valid @RequestBody Plan plan) {
        if (plan.months()!=1 && plan.months()!=12) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        if (!Boolean.TRUE.equals(db.queryForObject("select public.publish_plan(?,?,?,?,?)",Boolean.class,
                plan.name().strip(),plan.months(),plan.inr(),plan.spaces(),plan.staff()))) throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    @PostMapping("/platform/plans/{id}/archive")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void archive(@PathVariable UUID id) {
        if (!Boolean.TRUE.equals(db.queryForObject("select public.archive_plan(?)",Boolean.class,id)))
            throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    record Approval(@NotNull UUID id, @NotNull OffsetDateTime requested, @NotNull LocalDate through,
                    @Size(max=100) String reference) {}

    @PostMapping("/platform/approve")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void approve(@Valid @RequestBody Approval input, Principal operator) {
        if (!Boolean.TRUE.equals(db.queryForObject("select public.platform_approve(?,?,?,?,?)",Boolean.class,
                input.id(), input.requested(), input.through(), operator.getName(), input.reference()))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
    }
}
