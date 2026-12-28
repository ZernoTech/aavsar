package com.zernotech.aavsar.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.*;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth")
@Profile("runtime")
class WebsiteRegistration {
    private final JdbcTemplate db;
    private final PasswordEncoder passwords;
    private final Environment env;
    private final AuthenticationLimits limits;
    private final SecureRandom random = new SecureRandom();

    WebsiteRegistration(JdbcTemplate db, PasswordEncoder passwords, Environment env, AuthenticationLimits limits) {
        this.limits = limits;
        this.db = db;
        this.passwords = passwords;
        this.env = env;
    }

    record Signup(@NotBlank @Email @Size(max=254) String email,
                  @NotBlank @Size(max=150) String business) {}
    record Verification(@NotBlank @Email @Size(max=254) String email, @NotNull UUID challenge,
                        @NotBlank @Pattern(regexp="[0-9]{6}") String code,
                        @OwnerPassword String password) {}

    static byte[] digest(UUID challenge, String code) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(
                (challenge + ":" + code).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException ex) { throw new IllegalStateException(ex); }
    }

    @PostMapping("/register")
    @Transactional
    public Map<String,Object> register(@Valid @RequestBody Signup request, HttpServletRequest http) {
        String email = request.email().strip().toLowerCase(Locale.ROOT);
        String mode = env.getProperty("ZERNO_MAIL_MODE","disabled");
        boolean preview = mode.equals("preview") && "127.0.0.1".equals(env.getProperty("server.address"))
            && env.containsProperty("LOCALAPPDATA");
        if (!preview && !mode.equals("smtp")) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        if (!email.matches("[a-z0-9._%+\\-]+@[a-z0-9.\\-]+\\.[a-z]{2,}") ||
            request.business().chars().anyMatch(Character::isISOControl) || preview != email.endsWith(".test"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);

        limits.send(email, http);
        UUID challenge = UUID.randomUUID();
        String code = String.format(Locale.ROOT,"%06d",random.nextInt(1000000));
        boolean issue = Boolean.TRUE.equals(db.queryForObject(
            "select public.website_issue(?,?,?,?)", Boolean.class, email, request.business().strip(),
            digest(challenge,code), http.getRemoteAddr()));
        if (issue) {
            try {
                OwnerMail.send(env,preview,email,"Verify your Aavsar email","""
                    Enter this code in the Aavsar registration window to verify your email.

                    %s

                    It expires in 5 minutes. Only the newest code works.
                    Keep this code private. If you did not register, ignore this email.

                    ZERNO Technologies
                    """.formatted(code));
            } catch (Exception ex) { throw new ResponseStatusException(HttpStatus.BAD_GATEWAY); }
        }
        return Map.of("challenge",challenge,"preview",preview);
    }

    @PostMapping("/verify")
    public ResponseEntity<Void> verify(@Valid @RequestBody Verification request, HttpServletRequest http) {
        limits.verify(request.email(), http);
        boolean created = Boolean.TRUE.equals(db.queryForObject("select public.website_verify(?,?,?)",
            Boolean.class, request.email().strip().toLowerCase(Locale.ROOT),
            digest(request.challenge(),request.code()), passwords.encode(request.password())));
        return ResponseEntity.status(created ? HttpStatus.CREATED : HttpStatus.BAD_REQUEST).build();
    }
}
