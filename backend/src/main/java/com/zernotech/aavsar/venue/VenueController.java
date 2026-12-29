package com.zernotech.aavsar.venue;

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
@RequestMapping("/api/venues")
public class VenueController {
    private final VenueService service;

    VenueController(VenueService service) {
        this.service = service;
    }

    @ExceptionHandler(DuplicateKeyException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    void duplicate() {}

    @GetMapping("/halls/{hall}/pricing")
    public Map<String, Object> pricing(Principal principal, @PathVariable UUID hall) {
        return service.pricing(principal, hall);
    }

    @PostMapping("/halls/{hall}/slots")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, UUID> addSlot(Principal principal,
            @PathVariable UUID hall,
            @Valid @RequestBody VenueService.Slot input) {
        return service.addSlot(principal, hall, input);
    }

    @PutMapping("/halls/{hall}/slots/{slot}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void updateSlot(Principal principal,
            @PathVariable UUID hall,
            @PathVariable UUID slot,
            @Valid @RequestBody VenueService.Slot input) {
        service.updateSlot(principal, hall, slot, input);
    }

    @PostMapping("/halls/{hall}/slots/{slot}/packages")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, UUID> addPackage(Principal principal,
            @PathVariable UUID hall,
            @PathVariable UUID slot,
            @Valid @RequestBody VenueService.Rental input) {
        return service.addPackage(principal, hall, slot, input);
    }

    @PutMapping("/halls/{hall}/slots/{slot}/packages/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void updatePackage(Principal principal,
            @PathVariable UUID hall,
            @PathVariable UUID slot,
            @PathVariable UUID id,
            @Valid @RequestBody VenueService.Rental input) {
        service.updatePackage(principal, hall, slot, id, input);
    }

    @GetMapping
    public Map<String, Object> list(Principal principal) {
        return service.list(principal);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, UUID> create(Principal principal,
            @Valid @RequestBody VenueService.VenueInput input) {
        return service.create(principal, input);
    }

    @PutMapping("/{venue}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void update(Principal principal,
            @PathVariable UUID venue,
            @Valid @RequestBody VenueService.VenueInput input) {
        service.update(principal, venue, input);
    }

    @PostMapping("/{venue}/halls")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, UUID> addHall(Principal principal,
            @PathVariable UUID venue,
            @Valid @RequestBody VenueService.HallInput input) {
        return service.addHall(principal, venue, input);
    }

    @PutMapping("/{venue}/halls/{hall}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void editHall(Principal principal,
            @PathVariable UUID venue,
            @PathVariable UUID hall,
            @Valid @RequestBody VenueService.HallInput input) {
        service.editHall(principal, venue, hall, input);
    }

    @PatchMapping("/{venue}/halls/{hall}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void status(Principal principal,
            @PathVariable UUID venue,
            @PathVariable UUID hall,
            @Valid @RequestBody VenueService.Status input) {
        service.status(principal, venue, hall, input);
    }
}
