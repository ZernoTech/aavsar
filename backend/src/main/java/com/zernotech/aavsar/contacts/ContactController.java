package com.zernotech.aavsar.contacts;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.time.LocalDate;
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
@RequestMapping("/api/contacts")
@Transactional
public class ContactController {
    private final JdbcTemplate db;
    ContactController(JdbcTemplate db) { this.db = db; }

    record Customer(@NotBlank @Size(max=150) String name,
                    @NotNull @Pattern(regexp="[+]?[0-9 ()-]{7,30}") String phone,
                    @NotNull @Email @Size(max=254) String email) {
        String digits() {
            String digits = phone.replaceAll("[^0-9]", "");
            if (digits.length() < 7 || digits.length() > 15)
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            return digits;
        }
    }

    record Enquiry(@NotNull UUID customerId, @NotBlank @Size(max=150) String event,
                   @NotNull LocalDate start, @NotNull LocalDate end,
                   @NotNull @Min(1) @Max(1000000) Integer guests,
                   @NotNull @Pattern(regexp="Walk-in|Phone|WhatsApp|Referral|Other") String source,
                   @NotNull @Pattern(regexp="New|Contacted|Negotiating|Closed") String status,
                   LocalDate followUp, @NotNull @Size(max=3000) String notes,
                   @NotNull @Size(max=100) Set<@NotNull UUID> spaces) {}

    private void authorize(Principal principal) {
        String[] ids = principal.getName().split(":");
        db.queryForMap("select set_config('aavsar.user_id', ?, true), set_config('aavsar.tenant_id', ?, true)",
                ids[0], ids[1]);
        if (!Boolean.TRUE.equals(db.queryForObject("select can_manage_enquiries()", Boolean.class)))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private void require(int count) {
        if (count != 1) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    @ExceptionHandler(DuplicateKeyException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    void duplicate() {}

    @GetMapping
    public Map<String,Object> list(Principal principal) {
        authorize(principal);
        return Map.of("customers", db.queryForList("select id,name,phone,email from customers order by lower(name),id"),
                "enquiries", db.queryForList("""
                    select id,customer_id,event_name,start_date::text,end_date::text,guests,source,
                           case when exists(select from bookings b where b.enquiry_id=enquiries.id and b.cancelled_at is null)
                                then 'Booked' else status end as status,
                           follow_up::text,notes from enquiries order by follow_up nulls last,created_at desc
                    """),
                "spaces", db.queryForList("select enquiry_id,hall_id from enquiry_spaces"));
    }

    @PostMapping("/customers")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String,UUID> create(Principal principal, @Valid @RequestBody Customer c) {
        authorize(principal);
        return Map.of("id", db.queryForObject("insert into customers(name,phone,email) values (?,?,?) returning id",
                UUID.class, c.name().strip(), c.digits(), c.email()));
    }

    @PutMapping("/customers/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void edit(Principal principal, @PathVariable UUID id, @Valid @RequestBody Customer c) {
        authorize(principal);
        require(db.update("update customers set name=?,phone=?,email=? where id=?",
                c.name().strip(), c.digits(), c.email(), id));
    }

    @PostMapping("/enquiries")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String,UUID> open(Principal principal, @Valid @RequestBody Enquiry e) {
        authorize(principal);
        return Map.of("id", save(null,e));
    }

    @PutMapping("/enquiries/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revise(Principal principal, @PathVariable UUID id, @Valid @RequestBody Enquiry e) {
        authorize(principal);
        save(id,e);
    }

    private UUID save(UUID id, Enquiry e) {
        if (e.end().isBefore(e.start())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        LocalDate follow = e.status().equals("Closed") ? null : e.followUp();
        if (id == null) {
            var ids = db.queryForList("""
                    insert into enquiries(customer_id,event_name,start_date,end_date,guests,source,status,follow_up,notes)
                    select id,?,?,?,?,?,?,?,? from customers where id=? returning id
                    """, UUID.class, e.event().strip(), e.start(), e.end(), e.guests(), e.source(), e.status(),
                    follow,e.notes(),e.customerId());
            require(ids.size());
            id = ids.getFirst();
        } else {
            require(db.update("""
                    update enquiries set event_name=?,start_date=?,end_date=?,guests=?,source=?,status=?,follow_up=?,notes=?
                    where id=? and customer_id=? and not exists
                    (select from bookings b where b.enquiry_id=enquiries.id and b.cancelled_at is null)
                    """, e.event().strip(),e.start(),e.end(),e.guests(),e.source(),e.status(),follow,e.notes(),id,e.customerId()));
        }
        // Keep previously selected archived spaces, but reject new links to them.
        var previous = db.queryForList("select hall_id from enquiry_spaces where enquiry_id=?", UUID.class,id);
        for (UUID old : previous) if (!e.spaces().contains(old))
            db.update("delete from enquiry_spaces where enquiry_id=? and hall_id=?",id,old);
        for (UUID space : e.spaces()) if (!previous.contains(space))
            require(db.update("insert into enquiry_spaces(enquiry_id,hall_id) select ?,id from halls where id=? and active",id,space));
        return id;
    }
}
