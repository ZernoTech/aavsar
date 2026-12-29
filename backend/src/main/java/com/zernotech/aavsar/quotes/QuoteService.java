package com.zernotech.aavsar.quotes;

import com.zernotech.aavsar.tenancy.OwnerTenantContext;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
@Profile("runtime")
@Transactional
class QuoteService {
    private final JdbcTemplate db;
    private final OwnerTenantContext tenant;
    private final JsonMapper json;

    QuoteService(JdbcTemplate db, OwnerTenantContext tenant, JsonMapper json) {
        this.db = db;
        this.tenant = tenant;
        this.json = json;
    }

    record Item(UUID product, @NotBlank @Size(max = 2000) String description,
                @Min(1) @Max(1000000) int quantity,
                @NotNull @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal rate) {}
    record Offer(@Min(0) int previous, @NotNull @Pattern(regexp = "INR|PKR|USD|AED|GBP|EUR") String currency,
                 @NotNull @Size(max = 100) List<@NotNull @Valid Item> items,
                 @NotNull @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal total,
                 @NotNull @Size(max = 2000) String terms, @NotNull @Size(max = 1000) String note) {}

    private Map<String, Object> context(Principal principal, UUID id, boolean lock) {
        tenant.bind(principal);
        var rows = db.queryForList("""
                select t.name as business,c.name as customer,c.phone,c.email,e.event_name,e.guests,
                       e.start_date::text,e.end_date::text,e.status
                from enquiries e join customers c on e.customer_id=c.id join tenants t on t.id=e.tenant_id
                where e.id=? and can_manage_enquiries() and can_manage_venues()
                """ + (lock ? " for update of e" : ""), id);
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return rows.getFirst();
    }

    record Product(UUID product, UUID slot, String currency, BigDecimal rate, String description, boolean preferred) {}

    private List<Product> catalogue(UUID id) {
        return db.query("""
                select coalesce(p.id,s.id) as product, s.id as slot, s.currency,coalesce(p.total,s.rate) as rate,
                    concat(v.name,' / ',h.name,' · ',s.name,' (',to_char(s.starts,'HH24:MI'),'–',
                           to_char(s.ends,'HH24:MI'),case when s.ends<s.starts then ' next day' else '' end,')',
                           case when p.id is not null then concat(' · ',p.name,' — ',p.inclusions) else ' · Base rent' end)
                        as description,
                    exists(select from enquiry_spaces es where es.enquiry_id=? and es.hall_id=h.id) as preferred
                from hall_slots s join halls h on s.hall_id=h.id join venues v on v.id=h.venue_id
                cross join lateral (
                    select null::uuid id,null::numeric total,null::text name,null::text inclusions
                    union all select id,total,name,inclusions from rental_packages where slot_id=s.id and active
                ) p
                where h.active and s.active order by preferred desc, v.name,h.name,s.starts,p.name nulls first
                """, (row, index) -> new Product(row.getObject("product", UUID.class), row.getObject("slot", UUID.class),
                    row.getString("currency"), row.getBigDecimal("rate"), row.getString("description"),
                    row.getBoolean("preferred")), id);
    }

    public Map<String, Object> read(Principal principal, UUID enquiry) {
        var event = context(principal, enquiry, false);
        var history = db.queryForList("""
                select id,revision,issued_at,accepted_at,currency,snapshot::text,standard_total,offered_total,terms,internal_note
                from quotations where enquiry_id=? order by revision desc
                """, enquiry);
        for (var row : history) row.put("snapshot", json.readTree((String)row.get("snapshot")));
        return Map.of("event", event, "catalogue", catalogue(enquiry), "history", history);
    }

    private int latest(UUID enquiry) {
        var rows = db.queryForList("select revision,accepted_at from quotations where enquiry_id=? order by revision desc limit 1", enquiry);
        if (rows.isEmpty()) return 0;
        if (rows.getFirst().get("accepted_at") != null) throw new ResponseStatusException(HttpStatus.CONFLICT);
        return (int)rows.getFirst().get("revision");
    }

    public void save(Principal principal, UUID enquiry, Offer offer) {
        var event = context(principal, enquiry, true);
        int previous = latest(enquiry);
        if (previous != offer.previous() || "Closed".equals(event.get("status")))
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        if (offer.items().isEmpty()) {
            // A price-only negotiation copies the last issued snapshot, irrespective of current rates.
            int count = db.update("""
                    insert into quotations(enquiry_id,revision,currency,snapshot,standard_total,offered_total,terms,internal_note)
                    select enquiry_id,revision+1,currency,snapshot,standard_total,?,?,? from quotations
                    where enquiry_id=? and revision=? and currency=?
                    """, offer.total(), offer.terms(), offer.note(), enquiry, previous, offer.currency());
            if (count != 1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        } else {
            BigDecimal standard = standardTotal(offer, catalogue(enquiry));
            String snapshot = json.writeValueAsString(Map.of("event", event, "items", offer.items()));
            db.update("""
                    insert into quotations(enquiry_id,revision,currency,snapshot,standard_total,offered_total,terms,internal_note)
                    values(?,?,?,?::jsonb,?,?,?,?)
                    """, enquiry, previous + 1, offer.currency(), snapshot, standard, offer.total(), offer.terms(), offer.note());
        }
        db.update("""
                update enquiries set status='Negotiating' where id=? and not exists
                (select from bookings where enquiry_id=? and cancelled_at is null)
                """, enquiry, enquiry);
    }

    static BigDecimal standardTotal(Offer offer, List<Product> catalogue) {
        var products = new HashMap<UUID, Product>();
        for (var product : catalogue) products.putIfAbsent(product.product(), product);
        var slots = new HashSet<UUID>();
        BigDecimal standard = BigDecimal.ZERO;
        for (Item item : offer.items()) {
            if (item.product() != null) {
                Product product = products.get(item.product());
                if (product == null || !offer.currency().equals(product.currency())
                        || !slots.add(product.slot()) || !item.description().equals(product.description())
                        || item.rate().compareTo(product.rate()) != 0) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT);
                }
            }
            standard = standard.add(item.rate().multiply(BigDecimal.valueOf(item.quantity())));
        }
        if (standard.compareTo(new BigDecimal("99999999999999.99")) > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return standard;
    }

    public void accept(Principal principal, UUID enquiry, int revision) {
        var event = context(principal, enquiry, true);
        if (revision < 1 || latest(enquiry) != revision || "Closed".equals(event.get("status")))
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        db.update("update quotations set accepted_at=now() where enquiry_id=? and revision=?", enquiry, revision);
    }
}
