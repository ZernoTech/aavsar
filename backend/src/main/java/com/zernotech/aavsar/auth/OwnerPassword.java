package com.zernotech.aavsar.auth;

import jakarta.validation.Constraint;
import jakarta.validation.Payload;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import java.lang.annotation.*;
import java.text.Normalizer;
import java.util.Locale;
import java.util.Set;

@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.METHOD, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = OwnerPassword.Validator.class)
@interface OwnerPassword {
    String message() default "Choose a unique passphrase of 15–128 characters. Avoid common or repeated passwords.";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};

    // New credentials only. Never send a password or digest to a remote screening service.
    final class Validator implements ConstraintValidator<OwnerPassword,String> {
        private static final Set<String> COMMON = Set.of("password","passw0rd","password1","password123",
                "password1234","password12345","password123456","password1234567","password12345678",
                "password123456789","password1234567890","administrator","administrator123",
                "welcome123456789","qwertyuiopasdfgh","qwertyuiopasdfghjkl","qwertyuiop123456",
                "iloveyou","letmein","changeme","aavsar","zerno","zernotechnologies","aavsarpassword",
                "thisisapassword","thisismypassword","mysecretpassword","correcthorsebatterystaple",
                "123456789012345","1234567890123456","12345678901234567890");

        @Override public boolean isValid(String value, ConstraintValidatorContext context) {
            if (value == null || value.isBlank() || value.length() > 256) return false;
            int count = value.codePointCount(0,value.length());
            if (count < 15 || count > 128 || value.codePoints().anyMatch(c ->
                    Character.isISOControl(c) || Character.getType(c) == Character.SURROGATE)) return false;
            // Canonicalize only the comparison key. Preserve the exact password for hashing and login.
            String key = Normalizer.normalize(value,Normalizer.Form.NFKC).toLowerCase(Locale.ROOT)
                    .replaceAll("[\\p{Z}\\p{P}]","");
            if (COMMON.contains(key) || repeated(value)) return false;
            if (key.isEmpty()) return true;
            return !repeated(key) && !key.matches("(?:password|passw0rd|welcome|admin|aavsar|zerno|qwerty)[0-9]+");
        }

        private static boolean repeated(String word) {
            for (int n=1; n<=word.length()/2; n++) {
                if (word.length()%n==0 && word.substring(0,n).repeat(word.length()/n).equals(word)) return true;
            }
            return false;
        }
    }
}
