package com.zernotech.aavsar.auth;

import jakarta.mail.*;
import jakarta.mail.internet.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.net.URI;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static java.nio.charset.StandardCharsets.UTF_8;

@RestController
@Profile("platform")
@RequestMapping("/platform/invitations")
class OwnerInvitations {
    private final JdbcTemplate db;
    private final Environment env;

    OwnerInvitations(JdbcTemplate db, Environment env) {
        this.db = db;
        this.env = env;
    }

    private String mode() {
        String mode = env.getProperty("ZERNO_MAIL_MODE", "disabled");
        if ("preview".equals(mode) && "127.0.0.1".equals(env.getProperty("server.address"))
                && env.containsProperty("LOCALAPPDATA")) return mode;
        if ("smtp".equals(mode)) {
            for (String key : List.of("HOST","USER","PASSWORD","FROM","OWNER_URL"))
                if (env.getProperty("ZERNO_MAIL_" + key, "").isBlank()) return "disabled";
            return mode;
        }
        return "disabled";
    }

    @GetMapping
    Map<String,Object> list() {
        return Map.of("mode", mode(), "requests",
            db.queryForList("select * from public.platform_invitations()"));
    }

    record Invite(@Email @NotBlank @Size(max=254) String email,
                  @NotBlank @Size(max=150) String business, @NotNull Boolean existing, @NotBlank String mode) {}

    @PostMapping
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void invite(@Valid @RequestBody Invite request) {
        String channel = mode();
        String address = request.email().strip().toLowerCase(Locale.ROOT);
        String name = request.business().strip();
        if ("disabled".equals(channel)) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        if (!channel.equals(request.mode())) throw new ResponseStatusException(HttpStatus.CONFLICT);
        if (name.chars().anyMatch(Character::isISOControl) || !address.matches("[^\\s@<>;,]+@[^\\s@<>;,]+\\.[a-z]{2,}")
                || ("preview".equals(channel) && !address.endsWith(".test")))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        String code = UUID.randomUUID().toString();
        byte[] digest;
        try {
            digest = MessageDigest.getInstance("SHA-256").digest(code.getBytes(UTF_8));
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
        if (!Boolean.TRUE.equals(db.queryForObject("select public.platform_invite(?,?,?,?,?)",
                Boolean.class, address, name, request.existing(), digest, channel)))
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        try {
            deliver(channel, address, name, code);
        } catch (Exception failure) {
            // Roll back code rotation without exposing credentials or message contents.
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY);
        }
    }

    private void deliver(String channel, String address, String name, String code) throws Exception {
        boolean preview = channel.equals("preview");
        String url = preview ? "http://127.0.0.1:5173/" : env.getRequiredProperty("ZERNO_MAIL_OWNER_URL");
        URI origin = URI.create(url);
        boolean localTest = env.containsProperty("LOCALAPPDATA")
                && "127.0.0.1".equals(origin.getHost())
                && "http".equals(origin.getScheme())
                && origin.getPort() == 5173;
        if (!preview && !localTest && (!"https".equals(origin.getScheme()) || origin.getHost() == null
                || origin.getUserInfo() != null)) throw new IllegalArgumentException();
        String subject = "Activate your Aavsar owner account";
        String body = """
            Welcome to Aavsar!

            ZERNO has approved an owner invitation for %s.
            Open %s and select Activate with code.

            Your one-time code is
            %s

            Set a password of at least 15 characters and start your 30-day trial.
            This code expires in 24 hours. Keep it private. Only the newest code works.
            If you did not expect this invitation, ignore this message.

            ZERNO Technologies
            """.formatted(name, url, code);
        if (preview) {
            Path dir = Path.of(env.getRequiredProperty("LOCALAPPDATA"), "ZERNO", "Aavsar", "MailPreview");
            Files.createDirectories(dir);
            Files.writeString(dir.resolve(UUID.randomUUID()+".txt"),
                "To: "+address+"\nSubject: "+subject+"\n\n"+body, StandardOpenOption.CREATE_NEW);
            return;
        }
        Properties props = new Properties();
        props.setProperty("mail.smtp.host", env.getRequiredProperty("ZERNO_MAIL_HOST"));
        props.setProperty("mail.smtp.port", env.getProperty("ZERNO_MAIL_PORT", "587"));
        for (String key : List.of("auth","starttls.enable","starttls.required","ssl.checkserveridentity"))
            props.setProperty("mail.smtp."+key, "true");
        for (String key : List.of("timeout","connectiontimeout","writetimeout"))
            props.setProperty("mail.smtp."+key, "8000");
        MimeMessage message = new MimeMessage(Session.getInstance(props));
        message.setFrom(new InternetAddress(env.getRequiredProperty("ZERNO_MAIL_FROM"), true));
        message.setRecipient(Message.RecipientType.TO, new InternetAddress(address, true));
        message.setSubject(subject, "UTF-8");
        message.setText(body, "UTF-8");
        Transport.send(message, env.getRequiredProperty("ZERNO_MAIL_USER"),
            env.getRequiredProperty("ZERNO_MAIL_PASSWORD"));
    }
}
