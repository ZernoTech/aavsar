package com.zernotech.aavsar.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth")
@Profile("runtime")
class OwnerRecovery {
    private final JdbcTemplate db;
    private final Environment env;
    private final PasswordEncoder passwords;
    private final AuthenticationLimits limits;
    private final WorkspaceSessions sessions;
    private final SecureRandom random = new SecureRandom();
    private final ThreadPoolExecutor mail = new ThreadPoolExecutor(1, 2, 30, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(32), Thread.ofPlatform().daemon().name("owner-mail-",0).factory());
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(OwnerRecovery.class);

    OwnerRecovery(JdbcTemplate db, Environment env, PasswordEncoder passwords, AuthenticationLimits limits,
                  WorkspaceSessions sessions) {
        this.sessions = sessions;
        this.limits = limits;
        this.db = db;
        this.env = env;
        this.passwords = passwords;
    }

    @jakarta.annotation.PreDestroy
    void stop() { mail.shutdown(); }

    record Request(@NotBlank @Email @Size(max=254) String email) {}
    record Reset(@NotBlank @Email @Size(max=254) String email, @NotNull UUID challenge,
                 @NotBlank @Pattern(regexp="[0-9]{6}") String code,
                 @OwnerPassword String password,
                 @NotBlank @Size(min=8,max=16) String confirm) {}

    private boolean preview(String email) {
        String mode = env.getProperty("ZERNO_MAIL_MODE","");
        if (mode.equals("preview") && "127.0.0.1".equals(env.getProperty("server.address"))
                && env.containsProperty("LOCALAPPDATA") && email.endsWith(".test")) return true;
        if (mode.equals("smtp") && !email.endsWith(".test")) return false;
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
    }

    private void enqueue(boolean local, String email, String subject, String body) {
        try {
            mail.execute(() -> {
                try { OwnerMail.send(env,local,email,subject,body); }
                catch (Exception ex) { log.warn("Owner email delivery failed ({})",ex.getClass().getSimpleName()); }
            });
        } catch (RejectedExecutionException ex) { log.warn("Owner email queue full"); }
    }

    private record LoginChallenge(String email, UUID nonce) {}
    record LoginCode(@NotBlank @Email @Size(max=254) String email, @NotBlank @Pattern(regexp="[0-9]{6}") String code) {}

    @PostMapping("/send-login-code")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Map<String,Boolean> sendLoginCode(@Valid @RequestBody Request request, HttpServletRequest http) {
        String email = request.email().strip().toLowerCase(Locale.ROOT);
        boolean local = preview(email);
        limits.send(email, http);
        UUID nonce = UUID.randomUUID();
        String code = String.format(Locale.ROOT,"%06d",random.nextInt(1000000));
        if (Boolean.TRUE.equals(db.queryForObject("select public.issue_owner_login(?,?,?)",Boolean.class,
                email,WebsiteRegistration.digest(nonce,code),http.getRemoteAddr()))) {
            http.getSession().setAttribute("ownerLoginChallenge",new LoginChallenge(email,nonce));
            enqueue(local,email,"Your Aavsar sign-in code","""
                Enter this code in the Aavsar window where you requested it.

                %s

                This code expires in five minutes and works once. Keep it private.
                If you did not request a sign-in code, ignore this email.

                ZERNO Technologies
                """.formatted(code));
        }
        return Map.of("preview",local);
    }

    @PostMapping("/login-code")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void loginCode(@Valid @RequestBody LoginCode request, HttpServletRequest http, HttpServletResponse response) {
        limits.verify(request.email(), http);
        var session = http.getSession(false);
        if (session == null || !(session.getAttribute("ownerLoginChallenge") instanceof LoginChallenge challenge)
                || !challenge.email().equals(request.email().strip().toLowerCase(Locale.ROOT)))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        var auth = db.query("select * from public.consume_owner_login(?,?)", (row,i) ->
            UsernamePasswordAuthenticationToken.authenticated(
                row.getString("owner_id")+":"+row.getString("tenant"), null,
                AuthorityUtils.createAuthorityList("ROLE_OWNER","VERSION_"+row.getString("stamp"))),
            challenge.email(),WebsiteRegistration.digest(challenge.nonce(),request.code()))
            .stream().findFirst().orElseThrow(() -> {
                sessions.failed(challenge.email(),"OTP_FAILED",http);
                return new ResponseStatusException(HttpStatus.UNAUTHORIZED);
            });
        session.invalidate();
        sessions.start(http,auth,"EMAIL_OTP");
        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(auth);
        SecurityContextHolder.setContext(context);
        new HttpSessionSecurityContextRepository().saveContext(context,http,response);
    }

    @PostMapping("/forgot")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Map<String,Object> forgot(@Valid @RequestBody Request request, HttpServletRequest http) {
        String email = request.email().strip().toLowerCase(Locale.ROOT);
        boolean local = preview(email);
        limits.send(email, http);
        UUID challenge = UUID.randomUUID();
        String code = String.format(Locale.ROOT,"%06d",random.nextInt(1000000));
        if (Boolean.TRUE.equals(db.queryForObject("select public.issue_owner_reset(?,?,?)",Boolean.class,
                email,WebsiteRegistration.digest(challenge,code),http.getRemoteAddr()))) {
            enqueue(local,email,"Reset your Aavsar owner password","""
                Enter this code on the Aavsar password reset screen within five minutes.

                %s

                Never share this code. If you did not request a reset, ignore this message.
                Your password stays the same until a reset is completed.

                ZERNO Technologies
                """.formatted(code));
        }
        return Map.of("challenge",challenge,"preview",local);
    }

    @PostMapping("/reset")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reset(@Valid @RequestBody Reset request, HttpServletRequest http) {
        String email = request.email().strip().toLowerCase(Locale.ROOT);
        limits.verify(email, http);
        boolean local = preview(email);
        if (!request.password().equals(request.confirm()) ||
            !Boolean.TRUE.equals(db.queryForObject("select public.finish_owner_reset(?,?,?)",Boolean.class,
                email,WebsiteRegistration.digest(request.challenge(),request.code()),passwords.encode(request.password()))))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        enqueue(local,email,"Your Aavsar owner password changed","""
            Your Aavsar owner password was reset. Sign in again on each device.
            If you did not make this change, contact ZERNO support immediately.

            ZERNO Technologies
            """);
    }
}
