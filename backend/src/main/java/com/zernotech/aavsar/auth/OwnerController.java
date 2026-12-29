package com.zernotech.aavsar.auth;

import jakarta.validation.Valid;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
@Profile("runtime")
class OwnerController {
    private final AccountService accounts;
    private final SubscriptionService subscriptions;
    private final EmployeeService employees;

    OwnerController(AccountService accounts, SubscriptionService subscriptions, EmployeeService employees) {
        this.accounts = accounts;
        this.subscriptions = subscriptions;
        this.employees = employees;
    }

    @GetMapping("/csrf")
    Map<String, String> csrf(CsrfToken token) {
        return Map.of("token", token.getToken());
    }

    @PostMapping("/activate")
    @ResponseStatus(HttpStatus.CREATED)
    void activate(@Valid @RequestBody AccountService.Activation request) {
        accounts.activate(request);
    }

    @PostMapping("/activate-staff")
    @ResponseStatus(HttpStatus.CREATED)
    Map<String, String> activateStaff(@Valid @RequestBody AccountService.StaffActivation request) {
        return Map.of("login", accounts.activateStaff(request));
    }

    @PostMapping("/renewal")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void renew(Authentication principal, @RequestBody Map<String, UUID> request) {
        subscriptions.renew(principal, request.get("plan"));
    }

    @GetMapping("/me")
    Object me(Authentication principal) {
        if (principal.getAuthorities().stream().anyMatch(a -> "ROLE_STAFF".equals(a.getAuthority()))) {
            return employees.workspace(principal);
        }
        return subscriptions.ownerProfile(principal);
    }
}
