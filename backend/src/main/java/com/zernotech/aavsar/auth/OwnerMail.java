package com.zernotech.aavsar.auth;

import jakarta.mail.*;
import jakarta.mail.internet.*;
import java.nio.file.*;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import org.springframework.core.env.Environment;

final class OwnerMail {
    private OwnerMail() {}

    static void send(Environment env, boolean preview, String address, String subject, String body) throws Exception {
        if (preview) {
            Path dir = Path.of(env.getRequiredProperty("LOCALAPPDATA"), "ZERNO", "Aavsar", "MailPreview");
            Files.createDirectories(dir);
            expirePreviews(dir, Instant.now());
            Files.writeString(dir.resolve("aavsar-preview-"+UUID.randomUUID()+".txt"),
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

    static void expirePreviews(Path dir, Instant now) throws java.io.IOException {
        if (!Files.isDirectory(dir, LinkOption.NOFOLLOW_LINKS)) throw new java.io.IOException("Invalid preview directory");
        var cutoff = now.minus(Duration.ofDays(1));
        try (var files = Files.newDirectoryStream(dir, "aavsar-preview-*.txt")) {
            for (Path file : files) {
                if (!file.getFileName().toString().matches("aavsar-preview-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\\.txt")) continue;
                try {
                    if (Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS)
                            && !Files.getLastModifiedTime(file,LinkOption.NOFOLLOW_LINKS).toInstant().isAfter(cutoff)) {
                        Files.deleteIfExists(file);
                    }
                } catch (NoSuchFileException removedConcurrently) {
                    // Another delivery or the local test reader already removed it.
                }
            }
        }
    }
}
