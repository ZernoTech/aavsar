package com.zernotech.aavsar.calendar;

import com.zernotech.aavsar.tenancy.OwnerTenantContext;
import java.security.Principal;
import java.util.List;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** The tenant settings and booking row lock must last for the entire service operation. */
@Component
@Profile("runtime")
@Transactional(propagation = Propagation.MANDATORY)
class BookingAccess {
    private final JdbcTemplate db;
    private final OwnerTenantContext tenant;

    BookingAccess(JdbcTemplate db, OwnerTenantContext tenant) {
        this.db = db;
        this.tenant = tenant;
    }

    public void authorize(Principal principal) {
        tenant.bind(principal);
        if (!Boolean.TRUE.equals(db.queryForObject("select can_manage_venues() and can_manage_enquiries()", Boolean.class))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
    }

    public void lockAtStage(Principal principal, UUID id, String... allowed) {
        require(List.of(allowed).contains(lock(principal, id)));
    }

    public String lock(Principal principal, UUID id) {
        authorize(principal);
        var stages = db.queryForList("select stage from bookings where id=? for update", String.class, id);
        if (stages.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return stages.getFirst();
    }

    static void require(boolean condition) {
        if (!condition) throw new ResponseStatusException(HttpStatus.CONFLICT);
    }
}
