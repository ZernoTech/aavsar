package com.zernotech.aavsar.auth;

import java.util.UUID;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.authorization.AuthorizationManager;
import org.springframework.security.web.access.intercept.RequestAuthorizationContext;
import org.springframework.context.annotation.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.core.Authentication;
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
    @Profile("!runtime")
    UserDetailsService disabledAccounts() {
        return email -> { throw new UsernameNotFoundException("Unknown account"); };
    }

    @Bean
    @Profile("!runtime")
    SecurityFilterChain healthOnly(HttpSecurity http) throws Exception {
        return http.authorizeHttpRequests(a -> a.requestMatchers("/api/health").permitAll()
            .anyRequest().denyAll()).build();
    }

    private static boolean hasRole(Authentication auth, String role) {
        return auth != null && auth.getAuthorities().stream()
            .anyMatch(a -> a.getAuthority().equals("ROLE_" + role));
    }

    private AuthorizationManager<RequestAuthorizationContext> subscribed(SubscriptionService subscriptions, String role) {
        return (source, context) -> {
            var auth = source.get();
            if (!hasRole(auth, role)) return new AuthorizationDecision(false);
            UUID business = UUID.fromString(auth.getName().split(":")[1]);
            return new AuthorizationDecision(subscriptions.isOpen(business));
        };
    }

    @Bean
    @Profile("runtime")
    SecurityFilterChain security(HttpSecurity http, AuthenticationLimits limits, WorkspaceSessions sessions,
            AccountService accounts, SubscriptionService subscriptions, EmployeeService employees) throws Exception {
        http.addFilterBefore(limits.passwordFilter("/api/auth/login", false),
            org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter.class);
        http.addFilterBefore((request, response, chain) -> {
            var context = org.springframework.security.core.context.SecurityContextHolder.getContext();
            var auth = context.getAuthentication();
            var httpRequest = (HttpServletRequest) request;
            boolean owner = hasRole(auth, "OWNER");
            if ((owner || hasRole(auth, "STAFF")) &&
                    (!sessions.valid(httpRequest, auth) || (owner && !accounts.currentVersion(auth)))) {
                var session = httpRequest.getSession(false);
                if (session != null) session.invalidate();
                context.setAuthentication(null);
                ((HttpServletResponse) response).setStatus(401);
                return;
            }
            chain.doFilter(request, response);
        }, org.springframework.security.web.access.intercept.AuthorizationFilter.class);

        var ownerAccess = subscribed(subscriptions, "OWNER");
        var staffAccess = subscribed(subscriptions, "STAFF");
        return http.authorizeHttpRequests(a -> a
                .requestMatchers("/api/calendar/**", "/api/quotes/**", "/api/payments/**", "/api/bookings/**").access(ownerAccess)
                .requestMatchers("/owner.html", "/aavsar-logo.webp", "/api/auth/csrf",
                        "/api/auth/register", "/api/auth/verify", "/api/auth/activate", "/error").permitAll()
                .requestMatchers("/api/auth/activate-staff").permitAll()
                .requestMatchers("/api/auth/forgot", "/api/auth/reset").permitAll()
                .requestMatchers("/api/auth/send-login-code", "/api/auth/login-code").anonymous()
                .requestMatchers("/api/auth/renewal", "/api/auth/sessions", "/api/auth/sessions/**").hasRole("OWNER")
                .requestMatchers("/api/auth/me").access((source, ctx) ->
                    hasRole(source.get(), "OWNER")
                        ? new AuthorizationDecision(true) : staffAccess.authorize(source,ctx))
                .requestMatchers("/api/employee/**").access(staffAccess)
                .requestMatchers("/api/venues", "/api/venues/**", "/api/contacts/**").access(ownerAccess)
                .anyRequest().denyAll())
            .formLogin(f -> f.loginPage("/owner.html").loginProcessingUrl("/api/auth/login")
                .successHandler((req,res,auth) -> {
                    if (hasRole(auth, "STAFF")) {
                        boolean recorded = false;
                        try {
                            recorded = employees.recordLogin(auth);
                        } finally {
                            if (!recorded) req.getSession().invalidate();
                        }
                        if (!recorded) { res.setStatus(401); return; }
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
