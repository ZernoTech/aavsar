package com.zernotech.aavsar.venue;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Profile("runtime")
@RequestMapping("/api/venues")
@Transactional
public class VenueController {
    private final JdbcTemplate db;

    VenueController(JdbcTemplate db) { this.db = db; }

    record VenueInput(@NotBlank @Size(max=150) String name,
                      @NotBlank @Size(max=500) String address) {}
    record HallInput(@NotBlank @Size(max=200) String name,
                     @NotNull @Min(1) @Max(1000000) Integer capacity) {}
    record Status(@NotNull Boolean active) {}

    private void authorize(Principal principal) {
        String[] identity = principal.getName().split(":");
        db.queryForMap("select set_config('aavsar.user_id', ?, true), set_config('aavsar.tenant_id', ?, true)",
                identity[0], identity[1]);
        if (!Boolean.TRUE.equals(db.queryForObject("select can_manage_venues()", Boolean.class)))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private void requireOne(int count) {
        if (count != 1) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    @ExceptionHandler(DuplicateKeyException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    void duplicate() {}

    @GetMapping
    public Map<String, Object> list(Principal principal) {
        authorize(principal);
        return Map.of("venues", db.queryForList("select id, name, address from venues order by created_at, id"),
                "halls", db.queryForList("""
                    select id, venue_id, name, capacity, active from halls
                    order by active desc, created_at, id
                    """));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, UUID> create(Principal principal, @Valid @RequestBody VenueInput input) {
        authorize(principal);
        return Map.of("id", db.queryForObject("insert into venues(name,address) values (?,?) returning id",
                UUID.class, input.name().strip(), input.address().strip()));
    }

    @PutMapping("/{venue}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void update(Principal principal, @PathVariable UUID venue, @Valid @RequestBody VenueInput input) {
        authorize(principal);
        requireOne(db.update("update venues set name=?, address=? where id=?",
                input.name().strip(), input.address().strip(), venue));
    }

    @PostMapping("/{venue}/halls")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, UUID> addHall(Principal principal, @PathVariable UUID venue,
                                     @Valid @RequestBody HallInput input) {
        authorize(principal);
        var ids = db.queryForList("""
                insert into halls(venue_id,name,capacity)
                select id, ?, ? from venues where id=? returning id
                """, UUID.class, input.name().strip(), input.capacity(), venue);
        requireOne(ids.size());
        return Map.of("id", ids.getFirst());
    }

    @PutMapping("/{venue}/halls/{hall}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void editHall(Principal principal, @PathVariable UUID venue, @PathVariable UUID hall,
                         @Valid @RequestBody HallInput input) {
        authorize(principal);
        requireOne(db.update("update halls set name=?, capacity=? where venue_id=? and id=?",
                input.name().strip(), input.capacity(), venue, hall));
    }

    @PatchMapping("/{venue}/halls/{hall}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void status(Principal principal, @PathVariable UUID venue, @PathVariable UUID hall,
                       @Valid @RequestBody Status input) {
        authorize(principal);
        requireOne(db.update("update halls set active=? where venue_id=? and id=?", input.active(), venue, hall));
    }
}
