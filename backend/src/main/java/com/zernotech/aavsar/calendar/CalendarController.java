package com.zernotech.aavsar.calendar;

import jakarta.validation.Valid;
import java.security.Principal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("runtime")
@RequestMapping("/api/calendar")
public class CalendarController {
    private final CalendarService service;

    CalendarController(CalendarService service) {
        this.service = service;
    }

    @GetMapping
    public List<Map<String, Object>> calendar(Principal principal,
            @RequestParam LocalDateTime start,
            @RequestParam LocalDateTime end) {
        return service.calendar(principal, start, end);
    }

    @PostMapping("/check")
    public List<Map<String, Object>> check(Principal principal,
            @Valid @RequestBody CalendarService.Request input) {
        return service.check(principal, input);
    }

    @PostMapping("/confirm/{enquiry}")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, UUID> confirm(Principal principal,
            @PathVariable UUID enquiry,
            @Valid @RequestBody CalendarService.Request input) {
        return service.confirm(principal, enquiry, input);
    }

    @PostMapping("/{id}/cancel")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void cancel(Principal principal, @PathVariable UUID id) {
        service.cancel(principal, id);
    }
}
