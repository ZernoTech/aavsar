package com.zernotech.aavsar.auth;

import java.security.Principal;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Profile("runtime")
class EmployeeController {
    private final JdbcTemplate db;
    EmployeeController(JdbcTemplate db) { this.db=db; }

    record StageRequest(String stage) {}

    @PostMapping("/api/employee/bookings/{id}/stage")
    public void advance(Principal principal,@PathVariable UUID id,@RequestBody StageRequest request) {
        String[] ids=principal.getName().split(":");
        if(!Boolean.TRUE.equals(db.queryForObject("select public.employee_advance(?,?,?,?,?)",Boolean.class,
            UUID.fromString(ids[0]),UUID.fromString(ids[1]),UUID.fromString(ids[2]),id,request.stage())))
            throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    @PutMapping("/api/employee/tasks/{task}")
    public void finish(Principal principal,@PathVariable UUID task) {
        String[] ids=principal.getName().split(":");
        if (!Boolean.TRUE.equals(db.queryForObject("select public.employee_finish(?,?,?,?)",Boolean.class,
                UUID.fromString(ids[0]),UUID.fromString(ids[1]),UUID.fromString(ids[2]),task)))
            throw new ResponseStatusException(HttpStatus.CONFLICT);
    }
}
