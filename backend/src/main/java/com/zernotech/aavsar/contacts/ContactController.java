package com.zernotech.aavsar.contacts;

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
@RequestMapping("/api/contacts")
public class ContactController {
    private final ContactService contacts;

    ContactController(ContactService contacts) {
        this.contacts = contacts;
    }

    @ExceptionHandler(DuplicateKeyException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    void duplicate() {}

    @GetMapping
    public Map<String, Object> list(Principal principal) {
        return contacts.list(principal);
    }

    @PostMapping("/customers")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, UUID> create(Principal principal, @Valid @RequestBody ContactService.Customer customer) {
        return Map.of("id", contacts.createCustomer(principal, customer));
    }

    @PutMapping("/customers/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void edit(Principal principal, @PathVariable UUID id, @Valid @RequestBody ContactService.Customer customer) {
        contacts.editCustomer(principal, id, customer);
    }

    @PostMapping("/enquiries")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, UUID> open(Principal principal, @Valid @RequestBody ContactService.Enquiry enquiry) {
        return Map.of("id", contacts.openEnquiry(principal, enquiry));
    }

    @PutMapping("/enquiries/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revise(Principal principal, @PathVariable UUID id, @Valid @RequestBody ContactService.Enquiry enquiry) {
        contacts.reviseEnquiry(principal, id, enquiry);
    }
}
