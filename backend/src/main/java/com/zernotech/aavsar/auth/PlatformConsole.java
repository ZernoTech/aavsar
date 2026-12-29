package com.zernotech.aavsar.auth;

import jakarta.validation.Valid;
import java.security.Principal;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("platform")
class PlatformConsole {
    private final PlatformSubscriptionService subscriptions;

    PlatformConsole(PlatformSubscriptionService subscriptions) {
        this.subscriptions = subscriptions;
    }

    @GetMapping("/")
    void home(jakarta.servlet.http.HttpServletResponse response) throws java.io.IOException {
        response.sendRedirect("/platform.html");
    }

    @GetMapping("/platform/session")
    Map<String, Object> session(CsrfToken token) {
        return Map.of("token", token.getToken(), "plans", subscriptions.plans());
    }

    @GetMapping(value = "/platform/businesses", produces = "application/json")
    String businesses() {
        return subscriptions.businesses();
    }

    @PostMapping("/platform/plans")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void publish(@Valid @RequestBody PlatformSubscriptionService.Plan plan) {
        subscriptions.publish(plan);
    }

    @PostMapping("/platform/plans/{id}/archive")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void archive(@PathVariable UUID id) {
        subscriptions.archive(id);
    }

    @PostMapping("/platform/approve")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void approve(@Valid @RequestBody PlatformSubscriptionService.Approval input, Principal operator) {
        subscriptions.approve(input, operator.getName());
    }
}
