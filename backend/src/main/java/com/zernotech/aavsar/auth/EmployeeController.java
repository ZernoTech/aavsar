package com.zernotech.aavsar.auth;

import java.security.Principal;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("runtime")
class EmployeeController {
    private final EmployeeService employees;

    EmployeeController(EmployeeService employees) {
        this.employees = employees;
    }

    record StageRequest(String stage) {}

    @PostMapping("/api/employee/bookings/{id}/stage")
    public void advance(Principal principal, @PathVariable UUID id, @RequestBody StageRequest request) {
        employees.advance(principal, id, request.stage());
    }

    @PutMapping("/api/employee/tasks/{task}")
    public void finish(Principal principal, @PathVariable UUID task) {
        employees.finish(principal, task);
    }
}
