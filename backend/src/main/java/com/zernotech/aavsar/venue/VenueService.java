package com.zernotech.aavsar.venue;

import com.zernotech.aavsar.tenancy.OwnerTenantContext;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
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
class VenueService {
    private final JdbcTemplate db;
    private final OwnerTenantContext tenant;

    VenueService(JdbcTemplate db, OwnerTenantContext tenant) {
        this.db = db;
        this.tenant = tenant;
    }

    record VenueInput(@NotBlank @Size(max = 150) String name,
                      @NotBlank @Size(max = 500) String address) {}
    enum SpaceType { BANQUET_HALL, LAWN, CONFERENCE_ROOM, FUNCTION_ROOM, ROOM, TERRACE, OTHER }
    enum Facility { AC, PARKING, STAGE, KITCHEN, POWER_BACKUP, ACCESSIBLE, SOUND, WIFI, CHANGING_ROOM, WASHROOMS }
    record HallInput(@NotBlank @Size(max = 200) String name,
                     @NotNull @Min(1) @Max(1000000) Integer capacity,
                     SpaceType spaceType, Set<@NotNull Facility> facilities) {
        String typeCode() { return spaceType == null ? null : spaceType.name(); }
        String facilityCodes() {
            return facilities == null ? null : String.join(",", facilities.stream().map(Enum::name).sorted().toList());
        }
    }
    record Status(@NotNull Boolean active) {}
    record Slot(@NotBlank @Size(max = 80) String name,
                @NotNull @Pattern(regexp = "([01][0-9]|2[0-3]):[0-5][0-9]") String starts,
                @NotNull @Pattern(regexp = "([01][0-9]|2[0-3]):[0-5][0-9]") String ends,
                @NotNull @Pattern(regexp = "INR|PKR|USD|AED|GBP|EUR") String currency,
                @NotNull @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal rate,
                @NotNull Boolean active) {}
    record Rental(@NotBlank @Size(max = 80) String name, @NotBlank @Size(max = 1000) String inclusions,
                  @NotNull @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal total,
                  @NotNull Boolean active) {}

    private void authorize(Principal principal) {
        tenant.bind(principal);
        if (!Boolean.TRUE.equals(db.queryForObject("select can_manage_venues()", Boolean.class)))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private void requireOne(int count) {
        if (count != 1) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    private void lockActiveHall(Principal principal, UUID hall) {
        authorize(principal);
        requireOne(db.queryForList("select id from halls where id=? and active for share", hall).size());
    }

    public Map<String, Object> pricing(Principal principal, UUID hall) {
        lockActiveHall(principal, hall);
        return Map.of("slots", db.queryForList("""
                select id,name,to_char(starts,'HH24:MI') as starts,to_char(ends,'HH24:MI') as ends,
                       currency,rate,active from hall_slots where hall_id=? order by active desc, starts, ends
                """, hall), "packages", db.queryForList("""
                select p.id,p.slot_id,p.name,p.inclusions,p.total,p.active from rental_packages p
                join hall_slots s on s.id=p.slot_id where s.hall_id=? order by p.active desc,p.name
                """, hall));
    }

    public Map<String, UUID> addSlot(Principal principal, UUID hall, Slot input) {
        lockActiveHall(principal, hall);
        if (input.starts().equals(input.ends()) || !input.active())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return Map.of("id", db.queryForObject("""
                insert into hall_slots(hall_id,name,starts,ends,currency,rate)
                values (?,?,?::time,?::time,?,?) returning id
                """, UUID.class, hall, input.name().strip(), input.starts(), input.ends(), input.currency(), input.rate()));
    }

    public void updateSlot(Principal principal, UUID hall, UUID slot, Slot input) {
        lockActiveHall(principal, hall);
        if (input.starts().equals(input.ends())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        requireOne(db.update("""
                update hall_slots set name=?, starts=?::time, ends=?::time, rate=?, active=?
                where hall_id=? and id=? and currency=?
                """, input.name().strip(), input.starts(), input.ends(), input.rate(), input.active(),
                hall, slot, input.currency()));
    }

    private void lockActiveSlot(Principal principal, UUID hall, UUID slot) {
        lockActiveHall(principal, hall);
        requireOne(db.queryForList("select id from hall_slots where id=? and hall_id=? and active for share",
                slot, hall).size());
    }

    public Map<String, UUID> addPackage(Principal principal, UUID hall, UUID slot, Rental input) {
        lockActiveSlot(principal, hall, slot);
        if (!input.active()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return Map.of("id", db.queryForObject("""
                insert into rental_packages(slot_id,name,inclusions,total) values (?,?,?,?) returning id
                """, UUID.class, slot, input.name().strip(), input.inclusions().strip(), input.total()));
    }

    public void updatePackage(Principal principal, UUID hall, UUID slot, UUID id, Rental input) {
        lockActiveSlot(principal, hall, slot);
        requireOne(db.update("""
                update rental_packages set name=?, inclusions=?, total=?, active=? where slot_id=? and id=?
                """, input.name().strip(), input.inclusions().strip(), input.total(), input.active(), slot, id));
    }

    public Map<String, Object> list(Principal principal) {
        authorize(principal);
        return Map.of("venues", db.queryForList("select id, name, address from venues order by created_at, id"),
                "halls", db.query("""
                    select id, venue_id, name, capacity, active, space_type, facilities from halls
                    order by active desc, created_at, id
                    """, (row, index) -> Map.of(
                        "id", row.getObject("id"), "venue_id", row.getObject("venue_id"),
                        "name", row.getString("name"), "capacity", row.getInt("capacity"),
                        "active", row.getBoolean("active"), "space_type", row.getString("space_type"),
                        "facilities", row.getArray("facilities").getArray())));
    }

    public Map<String, UUID> create(Principal principal, VenueInput input) {
        authorize(principal);
        return Map.of("id", db.queryForObject("insert into venues(name,address) values (?,?) returning id",
                UUID.class, input.name().strip(), input.address().strip()));
    }

    public void update(Principal principal, UUID venue, VenueInput input) {
        authorize(principal);
        requireOne(db.update("update venues set name=?, address=? where id=?",
                input.name().strip(), input.address().strip(), venue));
    }

    public Map<String, UUID> addHall(Principal principal, UUID venue, HallInput input) {
        authorize(principal);
        var ids = db.queryForList("""
                insert into halls(venue_id,name,capacity,space_type,facilities)
                select id, ?, ?, coalesce(?, 'BANQUET_HALL'), string_to_array(coalesce(?, ''), ',')
                from venues where id=? returning id
                """, UUID.class, input.name().strip(), input.capacity(), input.typeCode(), input.facilityCodes(), venue);
        requireOne(ids.size());
        return Map.of("id", ids.getFirst());
    }

    public void editHall(Principal principal, UUID venue, UUID hall, HallInput input) {
        authorize(principal);
        requireOne(db.update("""
                update halls set name=?, capacity=?, space_type=coalesce(?,space_type),
                    facilities=coalesce(string_to_array(?, ','), facilities)
                where venue_id=? and id=?
                """, input.name().strip(), input.capacity(), input.typeCode(), input.facilityCodes(), venue, hall));
    }

    public void status(Principal principal, UUID venue, UUID hall, Status input) {
        authorize(principal);
        requireOne(db.update("update halls set active=? where venue_id=? and id=?", input.active(), venue, hall));
    }
}
