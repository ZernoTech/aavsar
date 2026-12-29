package com.zernotech.aavsar.contacts;

import com.zernotech.aavsar.tenancy.OwnerTenantContext;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.time.LocalDate;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("runtime")
@Transactional
class ContactService {
    private final JdbcTemplate db;
    private final OwnerTenantContext tenant;

    ContactService(JdbcTemplate db, OwnerTenantContext tenant) {
        this.db = db;
        this.tenant = tenant;
    }

    record Customer(@NotBlank @Size(max = 150) String name,
                    @NotNull @Pattern(regexp = "[+]?[0-9 ()-]{7,30}") String phone,
                    @NotNull @Email @Size(max = 254) String email) {
        String digits() {
            String digits = phone.replaceAll("[^0-9]", "");
            if (digits.length() < 7 || digits.length() > 15)
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            return digits;
        }
    }

    record Enquiry(@NotNull UUID customerId, @NotBlank @Size(max = 150) String event,
                   @NotNull LocalDate start, @NotNull LocalDate end,
                   @NotNull @Min(1) @Max(1000000) Integer guests,
                   @NotNull @Pattern(regexp = "Walk-in|Phone|WhatsApp|Referral|Other") String source,
                   @NotNull @Pattern(regexp = "New|Contacted|Negotiating|Closed") String status,
                   LocalDate followUp, @NotNull @Size(max = 3000) String notes,
                   @NotNull @Size(max = 100) Set<@NotNull UUID> spaces) {
        LocalDate followUpDate() {
            if (end.isBefore(start)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            return "Closed".equals(status) ? null : followUp;
        }
    }

    private void authorize(Principal principal) {
        tenant.bind(principal);
        if (!Boolean.TRUE.equals(db.queryForObject("select can_manage_enquiries()", Boolean.class)))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private void require(int count) {
        if (count != 1) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> list(Principal principal) {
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

    public UUID createCustomer(Principal principal, Customer customer) {
        authorize(principal);
        return db.queryForObject("insert into customers(name,phone,email) values (?,?,?) returning id",
            UUID.class, customer.name().strip(), customer.digits(), customer.email());
    }

    public void editCustomer(Principal principal, UUID id, Customer customer) {
        authorize(principal);
        require(db.update("update customers set name=?,phone=?,email=? where id=?",
            customer.name().strip(), customer.digits(), customer.email(), id));
    }

    public UUID openEnquiry(Principal principal, Enquiry enquiry) {
        authorize(principal);
        var ids = db.queryForList("""
            insert into enquiries(customer_id,event_name,start_date,end_date,guests,source,status,follow_up,notes)
            select id,?,?,?,?,?,?,?,? from customers where id=? returning id
            """, UUID.class, enquiry.event().strip(), enquiry.start(), enquiry.end(), enquiry.guests(),
            enquiry.source(), enquiry.status(), enquiry.followUpDate(), enquiry.notes(), enquiry.customerId());
        require(ids.size());
        UUID id = ids.getFirst();
        updateSpaces(id, enquiry.spaces());
        return id;
    }

    public void reviseEnquiry(Principal principal, UUID id, Enquiry enquiry) {
        authorize(principal);
        require(db.update("""
            update enquiries set event_name=?,start_date=?,end_date=?,guests=?,source=?,status=?,follow_up=?,notes=?
            where id=? and customer_id=? and not exists
                (select from bookings b where b.enquiry_id=enquiries.id and b.cancelled_at is null)
            """, enquiry.event().strip(), enquiry.start(), enquiry.end(), enquiry.guests(),
            enquiry.source(), enquiry.status(), enquiry.followUpDate(), enquiry.notes(), id, enquiry.customerId()));
        updateSpaces(id, enquiry.spaces());
    }

    private void updateSpaces(UUID id, Set<UUID> selected) {
        // Keep existing archived selections. Only active spaces can be added.
        var previous = new HashSet<>(db.queryForList(
            "select hall_id from enquiry_spaces where enquiry_id=?", UUID.class, id));
        for (UUID old : previous) {
            if (!selected.contains(old)) {
                db.update("delete from enquiry_spaces where enquiry_id=? and hall_id=?", id, old);
            }
        }
        for (UUID space : selected) {
            if (!previous.contains(space)) {
                require(db.update("""
                    insert into enquiry_spaces(enquiry_id,hall_id) select ?,id from halls where id=? and active
                    """, id, space));
            }
        }
    }
}
