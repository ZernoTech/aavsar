package com.zernotech.aavsar.auth;

import java.util.UUID;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.authorization.AuthorizationManager;
import org.springframework.security.web.access.intercept.RequestAuthorizationContext;
import org.springframework.context.annotation.*;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.*;
import org.springframework.security.crypto.password.*;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
@Profile("!platform")
class OwnerSecurity {
    @Bean
    PasswordEncoder passwords() {
        return new Pbkdf2PasswordEncoder("", 16, 600000,
                Pbkdf2PasswordEncoder.SecretKeyFactoryAlgorithm.PBKDF2WithHmacSHA256);
    }

    @Bean
    UserDetailsService owners(JdbcTemplate db, Environment env) {
        return email -> {
            if (!env.matchesProfiles("runtime") || email.length() > 254)
                throw new UsernameNotFoundException("Unknown owner");
            if (email.strip().matches("(?i)s-[0-9a-f]{12}"))
                return db.query("select * from public.staff_login(?)", (row,i) ->
                    User.withUsername(row.getString("staff_id")+":"+row.getString("tenant_id")+":"+row.getString("generation"))
                        .password(row.getString("encoded")).roles("STAFF").build(), email.strip())
                    .stream().findFirst().orElseThrow(() -> new UsernameNotFoundException("Unknown staff"));
            return db.query("select *, public.owner_version(account_id,business_id) as version from public.owner_login(?)", (row, i) ->
                    User.withUsername(row.getObject("account_id", UUID.class) + ":" +
                            row.getObject("business_id", UUID.class))
                        .password(row.getString("encoded")).authorities("ROLE_OWNER","VERSION_"+row.getString("version")).build(), email)
                    .stream().findFirst().orElseThrow(() -> new UsernameNotFoundException("Unknown owner"));
        };
    }

    private AuthorizationManager<RequestAuthorizationContext> subscribed(JdbcTemplate db, String role) {
        return (source, context) -> {
            var auth = source.get();
            if (auth.getAuthorities().stream().noneMatch(a -> a.getAuthority().equals("ROLE_" + role))) {
                return new AuthorizationDecision(false);
            }
            UUID business = UUID.fromString(auth.getName().split(":")[1]);
            return new AuthorizationDecision(Boolean.TRUE.equals(db.queryForObject(
                    "select public.subscription_open(?)", Boolean.class, business)));
        };
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http, Environment env, JdbcTemplate db, AuthenticationLimits limits,
                                 org.springframework.beans.factory.ObjectProvider<WorkspaceSessions> registry) throws Exception {
        if (!env.matchesProfiles("runtime")) {
            return http.authorizeHttpRequests(a -> a.requestMatchers("/api/health").permitAll()
                    .anyRequest().denyAll()).build();
        }
        var sessions = registry.getObject();
        http.addFilterBefore(limits.passwordFilter("/api/auth/login", false),
            org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter.class);
        http.addFilterBefore((request,response,chain) -> {
            var context = org.springframework.security.core.context.SecurityContextHolder.getContext();
            var auth = context.getAuthentication();
            if (auth != null && auth.getAuthorities().stream().anyMatch(a ->
                    "ROLE_OWNER".equals(a.getAuthority()) || "ROLE_STAFF".equals(a.getAuthority()))
                    && !sessions.valid((jakarta.servlet.http.HttpServletRequest) request, auth)) {
                var session = ((jakarta.servlet.http.HttpServletRequest) request).getSession(false);
                if (session != null) session.invalidate();
                context.setAuthentication(null);
                ((jakarta.servlet.http.HttpServletResponse) response).setStatus(401);
                return;
            }
            if (auth != null && auth.getAuthorities().stream().anyMatch(a -> "ROLE_OWNER".equals(a.getAuthority()))) {
                var ids = auth.getName().split(":");
                UUID version = db.queryForObject("select public.owner_version(?,?)", UUID.class,
                    UUID.fromString(ids[0]), UUID.fromString(ids[1]));
                if (version == null || auth.getAuthorities().stream().noneMatch(a -> ("VERSION_"+version).equals(a.getAuthority()))) {
                    var session = ((jakarta.servlet.http.HttpServletRequest) request).getSession(false);
                    if (session != null) session.invalidate();
                    context.setAuthentication(null);
                    ((jakarta.servlet.http.HttpServletResponse) response).setStatus(401);
                    return;
                }
            }
            chain.doFilter(request,response);
        }, org.springframework.security.web.access.intercept.AuthorizationFilter.class);
        return http.authorizeHttpRequests(a -> a
                .requestMatchers("/api/calendar/**", "/api/quotes/**", "/api/payments/**", "/api/bookings/**").access(subscribed(db,"OWNER"))
                .requestMatchers("/api/health", "/owner.html", "/api/auth/csrf",
                        "/api/auth/register", "/api/auth/verify", "/api/auth/activate", "/error").permitAll()
                .requestMatchers("/api/auth/activate-staff").permitAll()
                .requestMatchers("/api/auth/forgot", "/api/auth/reset").permitAll()
                .requestMatchers("/api/auth/send-login-code", "/api/auth/login-code").anonymous()
                .requestMatchers("/api/auth/renewal", "/api/auth/sessions", "/api/auth/sessions/**").hasRole("OWNER")
                .requestMatchers("/api/auth/me").access((source, ctx) ->
                    source.get().getAuthorities().stream().anyMatch(grant -> grant.getAuthority().equals("ROLE_OWNER"))
                        ? new AuthorizationDecision(true) : subscribed(db,"STAFF").authorize(source,ctx))
                .requestMatchers("/api/employee/**").access(subscribed(db,"STAFF"))
                .requestMatchers("/api/venues", "/api/venues/**", "/api/contacts/**").access(subscribed(db,"OWNER"))
                .anyRequest().denyAll())
            .formLogin(f -> f.loginPage("/owner.html").loginProcessingUrl("/api/auth/login")
                .successHandler((req,res,auth) -> {
                    String[] ids=auth.getName().split(":");
                    if(ids.length==3) {
                        boolean recorded=false;
                        try {
                            recorded=Boolean.TRUE.equals(db.queryForObject("select public.record_staff_login(?,?,?)",
                                Boolean.class,UUID.fromString(ids[0]),UUID.fromString(ids[1]),UUID.fromString(ids[2])));
                        } finally {
                            if(!recorded) req.getSession().invalidate();
                        }
                        if(!recorded) { res.setStatus(401); return; }
                    }
                    sessions.start(req,auth,"PASSWORD");
                    limits.passwordAccepted(req);
                    res.setStatus(204);
                })
                .failureHandler((req,res,ex) -> {
                    sessions.failed(req.getParameter("username"),"PASSWORD_FAILED",req);
                    res.setStatus(401);
                }).permitAll())
            .logout(l -> l.logoutUrl("/api/auth/logout")
                .addLogoutHandler((req,res,auth) -> sessions.logout(req))
                .logoutSuccessHandler((req,res,auth) -> res.setStatus(204)))
            .exceptionHandling(e -> e.authenticationEntryPoint((req,res,ex) -> res.setStatus(401)))
            .build();
    }
}
