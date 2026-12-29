package com.zernotech.aavsar.calendar;

import static com.zernotech.aavsar.calendar.BookingAccess.require;

import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Profile("runtime")
@Transactional
class InventoryService {
    private final JdbcTemplate db;
    private final BookingAccess access;

    InventoryService(JdbcTemplate db, BookingAccess access) {
        this.db = db;
        this.access = access;
    }

    record Item(@NotBlank @Size(max = 100) String name, @Min(1) @Max(1000000) int quantity, @Size(max = 60) String category) {}
    record Allocation(@NotNull UUID item, @Min(1) @Max(1000000) int quantity) {}
    record Returns(@Min(0) @Max(1000000) int returned, @Min(0) @Max(1000000) int damaged,
                   @Min(0) @Max(1000000) int missing, @Min(0) @Max(1000000) int consumed) {}

    public void createItem(Principal principal, Item item) {
        access.authorize(principal);
        UUID id = db.queryForObject("insert into stock_items(name,quantity) values (?,?) returning id",
                UUID.class, item.name().strip(), item.quantity());
        if (item.category() != null && !item.category().isBlank())
            db.update("update stock_items set category=? where id=?", item.category().strip(), id);
    }

    record Details(@NotBlank @Size(max = 60) String category, @NotBlank @Size(max = 24) String unit,
                   @Min(0) @Max(1000000) int minimum, @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal cost) {}
    record Supplier(@NotBlank @Size(max = 100) String name, @Size(max = 120) String contact) {}
    record Recovery(@NotNull @Pattern(regexp="damaged|missing") String kind,
                    @Min(1) @Max(1000000) int quantity, @Min(0) @Max(1000000) int previous) {}

    public void updateDetails(Principal principal, UUID item, Details details) {
        access.authorize(principal);
        require(db.update("update stock_items set category=?,unit=?,minimum=?,unit_cost=? where id=?",
                details.category().strip(), details.unit().strip(), details.minimum(), details.cost(), item) == 1);
    }

    public void createSupplier(Principal principal, Supplier supplier) {
        access.authorize(principal);
        db.update("insert into stock_suppliers(name,contact) values (?,?)", supplier.name().strip(), supplier.contact());
    }

    public void recover(Principal principal, UUID booking, UUID item, Recovery recovery) {
        access.authorize(principal);
        lockItem(item);
        require(db.update("""
            insert into stock_recoveries(booking_id,item_id,kind,quantity,previous)
            select booking_id,item_id,?,?,? from booking_stock
            where booking_id=? and item_id=? and settled_at is not null
              and case when ?='damaged' then damaged else missing end >= ?
              and (select coalesce(sum(quantity),0) from stock_recoveries
                   where booking_id=? and item_id=? and kind=?)=?
            """, recovery.kind(), recovery.quantity(), recovery.previous(), booking, item, recovery.kind(), recovery.quantity() + recovery.previous(),
                booking, item, recovery.kind(), recovery.previous()) == 1);
        require(db.update("update stock_items set quantity=quantity+? where id=? and quantity<=?",
                recovery.quantity(), item, Integer.MAX_VALUE - recovery.quantity()) == 1);
    }

    record Delivery(@NotBlank @Size(max = 100) String reference, @Min(1) @Max(1000000) int quantity,
                    UUID supplier, @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal purchaseCost) {}

    public List<Map<String, Object>> receipts(Principal principal) {
        access.authorize(principal);
        return db.queryForList("select item_id,reference,quantity,received_at,supplier_id,purchase_cost from stock_receipts order by received_at desc");
    }

    public void receive(Principal principal, UUID item, Delivery delivery) {
        access.authorize(principal);
        lockItem(item);
        if (delivery.supplier() != null)
            require(!db.queryForList("select id from stock_suppliers where id=?", delivery.supplier()).isEmpty());
        db.update("insert into stock_receipts(item_id,reference,quantity,supplier_id,purchase_cost) values (?,?,?,?,?)",
                item, delivery.reference().strip(), delivery.quantity(), delivery.supplier(), delivery.purchaseCost());
        require(db.update("update stock_items set quantity=quantity+? where id=? and quantity<=?",
                delivery.quantity(), item, Integer.MAX_VALUE - delivery.quantity()) == 1);
    }

    private void lockItem(UUID item) {
        require(!db.queryForList("select id from stock_items where id=? for update", item).isEmpty());
    }

    public void reserve(Principal principal, UUID id, Allocation allocation) {
        access.lockAtStage(principal, id, "Confirmed", "Preparing");
        lockItem(allocation.item());
        // Peak simultaneous demand occurs at the requested start or an overlapping booking start.
        require(Boolean.TRUE.equals(db.queryForObject("""
            with target as (select starts,ends from bookings where id=?),
            existing as (
                select b.starts,b.ends,s.quantity from booking_stock s join bookings b on b.id=s.booking_id
                cross join target t where s.item_id=? and s.released_at is null and s.settled_at is null
                and b.starts<t.ends and b.ends>t.starts
            ), points as (select starts from target union select starts from existing where starts>=(select starts from target))
            select i.quantity >= ? + coalesce((select max((select coalesce(sum(e.quantity),0) from existing e
                where e.starts<=p.starts and e.ends>p.starts)) from points p),0)
            from stock_items i where i.id=?
            """, Boolean.class, id, allocation.item(), allocation.quantity(), allocation.item())));
        require(db.update("""
            insert into booking_stock(booking_id,item_id,quantity) values (?,?,?)
            on conflict (tenant_id,booking_id,item_id) do update set quantity=excluded.quantity,released_at=null
            where booking_stock.released_at is not null
            """, id, allocation.item(), allocation.quantity()) == 1);
    }

    public void issue(Principal principal, UUID id, UUID item) {
        access.lockAtStage(principal, id, "Preparing");
        lockItem(item);
        require(db.update("""
            update booking_stock set issued_at=clock_timestamp()
            where booking_id=? and item_id=? and issued_at is null and released_at is null
              and quantity <= (select quantity from stock_items where id=?) -
                (select coalesce(sum(quantity),0) from booking_stock where item_id=? and issued_at is not null and settled_at is null)
            """, id, item, item, item) == 1);
    }

    public void release(Principal principal, UUID id, UUID item) {
        access.lockAtStage(principal, id, "Confirmed", "Preparing");
        require(db.update("update booking_stock set released_at=now() where booking_id=? and item_id=? and issued_at is null and released_at is null", id, item) == 1);
    }

    public void reconcile(Principal principal, UUID id, UUID item, Returns returns) {
        access.lockAtStage(principal, id, "Preparing", "In progress", "Completed");
        lockItem(item);
        int unavailable = returns.damaged() + returns.missing() + returns.consumed();
        require(db.update("""
            update booking_stock set returned=?,damaged=?,missing=?,consumed=?,settled_at=clock_timestamp()
            where booking_id=? and item_id=? and issued_at is not null and settled_at is null and quantity=?
            """, returns.returned(), returns.damaged(), returns.missing(), returns.consumed(), id, item, unavailable + returns.returned()) == 1);
        db.update("update stock_items set quantity=quantity-? where id=?", unavailable, item);
    }
}
