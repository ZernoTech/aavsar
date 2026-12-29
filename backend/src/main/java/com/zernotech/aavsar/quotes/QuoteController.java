package com.zernotech.aavsar.quotes;

import jakarta.validation.Valid;
import java.security.Principal;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("runtime")
@RequestMapping("/api/quotes/{enquiry}")
public class QuoteController {
    private final QuoteService service;

    QuoteController(QuoteService service) {
        this.service = service;
    }

    @GetMapping
    public Map<String, Object> read(Principal principal, @PathVariable UUID enquiry) {
        return service.read(principal, enquiry);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public void save(Principal principal,
            @PathVariable UUID enquiry,
            @Valid @RequestBody QuoteService.Offer offer) {
        service.save(principal, enquiry, offer);
    }

    @PostMapping("/{revision}/accept")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void accept(Principal principal, @PathVariable UUID enquiry, @PathVariable int revision) {
        service.accept(principal, enquiry, revision);
    }
}
