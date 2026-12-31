package com.zernotech.aavsar.calendar;

import jakarta.validation.constraints.*;
import java.security.Principal;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("runtime")
@Transactional
class CalendarService {
    private final JdbcTemplate db;
    private final BookingAccess access;

    CalendarService(JdbcTemplate db, BookingAccess access) {
        this.db = db;
        this.access = access;
    }

    record Request(@NotNull LocalDateTime start, @NotNull LocalDateTime end,
                   @NotEmpty @Size(max = 100) Set<@NotNull UUID> spaces) {}

    private void validate(LocalDateTime start, LocalDateTime end) {
        if (!start.isBefore(end) || start.getSecond() != 0 || end.getSecond() != 0 ||
                start.getNano() != 0 || end.getNano() != 0 || start.getYear() < 1 || end.getYear() > 9999)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }

    private UUID[] lockActiveSpaces(Request input, boolean confirming) {
        validate(input.start(), input.end());
        // Lock all visible halls in database order in one round trip. Never accept
        // a partial selection if any hall was archived or belongs to another owner.
        var ids = input.spaces().toArray(UUID[]::new);
        // Competing writers must queue before inserting into the overlap exclusion
        // index. NO KEY UPDATE conflicts with another confirmer but permits FK reads.
        String lock = confirming ? " for no key update" : " for share";
        var locked = db.queryForList(
            "select id from halls where active and id=any(?::uuid[]) order by id" + lock,
            UUID.class, (Object) ids);
        if (locked.size() != ids.length) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return locked.toArray(UUID[]::new);
    }

    private List<Map<String, Object>> events(LocalDateTime start, LocalDateTime end, UUID[] selected) {
        String sql = """
            select b.id,b.enquiry_id,b.stage,b.event_name,b.guests,c.name as customer,s.hall_id,
                   to_char(b.starts,'YYYY-MM-DD"T"HH24:MI') as starts,
                   to_char(b.ends,'YYYY-MM-DD"T"HH24:MI') as ends
            from bookings b join booking_spaces s on s.booking_id=b.id
            join enquiries e on e.id=b.enquiry_id join customers c on c.id=e.customer_id
            where not s.released and b.cancelled_at is null
              and tsrange(s.starts,s.ends,'[)') && tsrange(?,?,'[)')
            """;
        String order = " order by b.starts,b.id,s.hall_id";
        if (selected == null) return db.queryForList(sql + order, start, end);
        return db.queryForList(sql + " and s.hall_id=any(?::uuid[])" + order, start, end, selected);
    }

    public List<Map<String, Object>> calendar(Principal principal, LocalDateTime start, LocalDateTime end) {
        access.authorize(principal);
        validate(start, end);
        return events(start, end, null);
    }

    public List<Map<String, Object>> check(Principal principal, Request input) {
        access.authorize(principal);
        return events(input.start(), input.end(), lockActiveSpaces(input, false));
    }

    public Map<String, UUID> confirm(Principal principal, UUID enquiry, Request input) {
        access.authorize(principal);
        var selected = lockActiveSpaces(input, true);
        if (!Boolean.TRUE.equals(db.queryForObject("""
                select exists(select from quotations q where q.enquiry_id=? and q.accepted_at is not null
                    and (q.offered_total=0 or exists(select from payments p where p.quote_id=q.id)))
                """, Boolean.class, enquiry)))
            throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED);
        try {
            return createBooking(enquiry, input, selected);
        } catch (DataAccessException ex) {
            // PostgreSQL exclusion constraint (overlap) or unique constraint (duplicate confirmation).
            if (ex.getMostSpecificCause() instanceof SQLException sql &&
                    ("23P01".equals(sql.getSQLState()) || "23505".equals(sql.getSQLState()))) {
                throw new ResponseStatusException(HttpStatus.CONFLICT);
            }
            throw ex;
        }
    }

    private Map<String, UUID> createBooking(UUID enquiry, Request input, UUID[] selected) {
        var ids = db.queryForList("""
            insert into bookings(enquiry_id,event_name,guests,starts,ends)
            select id,event_name,guests,?,? from enquiries where id=? and status <> 'Closed' for update
            returning id
            """, UUID.class, input.start(), input.end(), enquiry);
        if (ids.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        UUID id = ids.getFirst();
        db.update("insert into booking_history(booking_id,stage) values (?,'Confirmed')", id);
        db.update("""
            insert into booking_spaces(booking_id,hall_id,starts,ends)
            select ?,hall_id,?,? from unnest(?::uuid[]) as selected(hall_id) order by hall_id
            """, id, input.start(), input.end(), selected);
        db.update("update enquiries set follow_up=null where id=?", enquiry);
        return Map.of("id", id);
    }

    public void cancel(Principal principal, UUID id) {
        access.authorize(principal);
        if (db.update("update bookings set stage='Cancelled',cancelled_at=now() where id=? and stage in ('Confirmed','Preparing')", id) != 1)
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        if (Boolean.TRUE.equals(db.queryForObject("select exists(select from booking_stock where booking_id=? and issued_at is not null and settled_at is null)", Boolean.class, id)))
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        db.update("update booking_stock set released_at=now() where booking_id=? and issued_at is null and released_at is null", id);
        db.update("insert into booking_history(booking_id,stage) values (?,'Cancelled')", id);
        db.update("update booking_spaces set released=true where booking_id=?", id);
    }
}
