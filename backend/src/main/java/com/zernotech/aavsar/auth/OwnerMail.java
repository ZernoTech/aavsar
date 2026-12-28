package com.zernotech.aavsar.auth;

import jakarta.mail.*;
import jakarta.mail.internet.*;
import java.nio.file.*;
import java.util.*;
import org.springframework.core.env.Environment;

final class OwnerMail {
    private OwnerMail() {}

    static void send(Environment env, boolean preview, String address, String subject, String body) throws Exception {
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
