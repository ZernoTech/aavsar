package com.zernotech.aavsar.auth;

import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("platform")
@RequestMapping("/platform/invitations")
class OwnerInvitations {
    private final InvitationService service;

    OwnerInvitations(InvitationService service) {
        this.service = service;
    }

    @GetMapping
    Map<String, Object> list() {
        return service.list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void invite(@Valid @RequestBody InvitationService.Invite request) {
        service.invite(request);
    }
}
