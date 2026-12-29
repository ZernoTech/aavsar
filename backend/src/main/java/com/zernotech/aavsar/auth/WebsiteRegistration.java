package com.zernotech.aavsar.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("runtime")
@RequestMapping("/api/auth")
class WebsiteRegistration {
    private final RegistrationService service;

    WebsiteRegistration(RegistrationService service) {
        this.service = service;
    }

    @PostMapping("/register")
    Map<String, Object> register(@Valid @RequestBody RegistrationService.Signup request,
            HttpServletRequest http) {
        return service.register(request, http);
    }

    @PostMapping("/verify")
    ResponseEntity<Void> verify(@Valid @RequestBody RegistrationService.Verification request,
            HttpServletRequest http) {
        boolean created = service.verify(request, http);
        return ResponseEntity.status(created ? HttpStatus.CREATED : HttpStatus.BAD_REQUEST).build();
    }
}
