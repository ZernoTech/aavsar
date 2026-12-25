package com.zernotech.aavsar.calendar;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Profile("runtime")
@RequestMapping("/api/calendar")
@Transactional
public class CalendarController {
    private final JdbcTemplate db;

    CalendarController(JdbcTemplate db) { this.db = db; }

    record Request(@NotNull LocalDateTime start, @NotNull LocalDateTime end,
                   @NotEmpty @Size(max=100) Set<@NotNull UUID> spaces) {}

    private void authorize(Principal principal) {
        String[] parts = principal.getName().split(":");
        db.queryForMap("select set_config('aavsar.user_id',?,true),set_config('aavsar.tenant_id',?,true)",
                parts[0],parts[1]);
        if (!Boolean.TRUE.equals(db.queryForObject("select can_manage_enquiries() and can_manage_venues()", Boolean.class)))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private void validate(LocalDateTime start, LocalDateTime end) {
        if (!start.isBefore(end) || start.getSecond()!=0 || end.getSecond()!=0 ||
                start.getNano()!=0 || end.getNano()!=0 || start.getYear()<1 || end.getYear()>9999)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }

    private List<UUID> spaces(Request input) {
        validate(input.start(),input.end());
        // Lock active spaces in a stable order, including when selections arrive in reverse order.
        var sorted = input.spaces().stream().sorted().toList();
        for (UUID id : sorted)
            if (db.queryForList("select id from halls where id=? and active for share",id).isEmpty())
                throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return sorted;
    }

    private List<Map<String,Object>> events(LocalDateTime start, LocalDateTime end) {
        return db.queryForList("""
            select b.id,b.enquiry_id,b.stage,b.event_name,b.guests,c.name as customer,s.hall_id,
                   to_char(b.starts,'YYYY-MM-DD"T"HH24:MI') as starts,
                   to_char(b.ends,'YYYY-MM-DD"T"HH24:MI') as ends
            from bookings b join booking_spaces s on s.booking_id=b.id
            join enquiries e on e.id=b.enquiry_id join customers c on c.id=e.customer_id
            where not s.released and b.cancelled_at is null
              and tsrange(s.starts,s.ends,'[)') && tsrange(?,?,'[)')
            order by b.starts,b.id,s.hall_id
            """,start,end);
    }

    @GetMapping
    public List<Map<String,Object>> calendar(Principal principal, @RequestParam LocalDateTime start,
                                              @RequestParam LocalDateTime end) {
        authorize(principal);
        validate(start,end);
        return events(start,end);
    }

    @PostMapping("/check")
    public List<Map<String,Object>> check(Principal principal,@Valid @RequestBody Request input) {
        authorize(principal);
        spaces(input);
        return events(input.start(),input.end()).stream()
                .filter(row -> input.spaces().contains(row.get("hall_id"))).toList();
    }

    @PostMapping("/confirm/{enquiry}")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String,UUID> confirm(Principal principal,@PathVariable UUID enquiry,@Valid @RequestBody Request input) {
        authorize(principal);
        var selected = spaces(input);
        if (!Boolean.TRUE.equals(db.queryForObject("""
                select exists(select from quotations q where q.enquiry_id=? and q.accepted_at is not null
                    and (q.offered_total=0 or exists(select from payments p where p.quote_id=q.id)))
                """,Boolean.class,enquiry)))
            throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED);
        try {
            var ids = db.queryForList("""
                insert into bookings(enquiry_id,event_name,guests,starts,ends)
                select id,event_name,guests,?,? from enquiries where id=? and status <> 'Closed' for update
                returning id
                """,UUID.class,input.start(),input.end(),enquiry);
            if (ids.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            UUID id = ids.getFirst();
            db.update("insert into booking_history(booking_id,stage) values (?,'Confirmed')",id);
            for (UUID space : selected)
                db.update("insert into booking_spaces(booking_id,hall_id,starts,ends) values (?,?,?,?)",
                        id,space,input.start(),input.end());
            db.update("update enquiries set follow_up=null where id=?",enquiry);
            return Map.of("id",id);
        } catch (DataAccessException ex) {
            if (ex.getMostSpecificCause() instanceof SQLException sql &&
                    Set.of("23P01","23505").contains(sql.getSQLState()))
                throw new ResponseStatusException(HttpStatus.CONFLICT);
            throw ex;
        }
    }

    @PostMapping("/{id}/cancel")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void cancel(Principal principal,@PathVariable UUID id) {
        authorize(principal);
        if (db.update("update bookings set stage='Cancelled',cancelled_at=now() where id=? and stage in ('Confirmed','Preparing')",id)!=1)
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        if (Boolean.TRUE.equals(db.queryForObject("select exists(select from booking_stock where booking_id=? and issued_at is not null and settled_at is null)",Boolean.class,id)))
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        db.update("update booking_stock set released_at=now() where booking_id=? and issued_at is null and released_at is null",id);
        db.update("insert into booking_history(booking_id,stage) values (?,'Cancelled')",id);
        db.update("update booking_spaces set released=true where booking_id=?",id);
    }
}
