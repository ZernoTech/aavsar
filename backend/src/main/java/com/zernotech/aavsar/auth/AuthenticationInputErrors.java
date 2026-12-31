package com.zernotech.aavsar.auth;

import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

// Spring's default resolver can include rejected credentials in its warning logs.
@RestControllerAdvice(assignableTypes = {OwnerController.class, WebsiteRegistration.class, OwnerRecovery.class})
class AuthenticationInputErrors {
    @ExceptionHandler({MethodArgumentNotValidException.class, HttpMessageNotReadableException.class})
    ResponseEntity<Void> badCredentialsInput(Exception exception) {
        if (exception instanceof MethodArgumentNotValidException invalid
                && invalid.getBindingResult().getFieldErrors("password").stream()
                        .anyMatch(error -> "OwnerPassword".equals(error.getCode()))) {
            return ResponseEntity.badRequest().header("X-Aavsar-Password-Policy","rejected").build();
        }
        return ResponseEntity.badRequest().build();
    }
}
