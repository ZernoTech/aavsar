package com.zernotech.aavsar.auth;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Locale;
import java.util.UUID;

final class EmailOtp {
    private static final SecureRandom RANDOM = new SecureRandom();

    private EmailOtp() {}

    static String normalize(String email) {
        return email.strip().toLowerCase(Locale.ROOT);
    }

    static String generate() {
        return String.format(Locale.ROOT, "%06d", RANDOM.nextInt(1_000_000));
    }

    static byte[] digest(UUID challenge, String code) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(
                (challenge + ":" + code).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException ex) { throw new IllegalStateException(ex); }
    }
}
