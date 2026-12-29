package com.zernotech.aavsar.quotes;

import jakarta.validation.Valid;
import java.security.Principal;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("runtime")
@RequestMapping("/api/payments/{enquiry}")
public class PaymentController {
    private final PaymentService service;

    PaymentController(PaymentService service) {
        this.service = service;
    }

    @ExceptionHandler(DuplicateKeyException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    void duplicate() {}

    @GetMapping
    public Map<String, Object> ledger(Principal principal, @PathVariable UUID enquiry) {
        return service.ledger(principal, enquiry);
    }

    @PostMapping
    public Map<String, Object> recordPayment(Principal principal,
            @PathVariable UUID enquiry,
            @Valid @RequestBody PaymentService.Payment payment) {
        return service.recordPayment(principal, enquiry, payment);
    }
}
