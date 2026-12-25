package com.zernotech.aavsar.calendar;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.util.*;
import java.math.BigDecimal;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Profile("runtime")
@RequestMapping("/api/bookings")
@Transactional
public class BookingController {
    private final JdbcTemplate db;
    BookingController(JdbcTemplate db) { this.db = db; }

    record Step(@NotBlank String stage) {}
    record Task(@NotBlank @Size(max=160) String title,@NotBlank @Size(max=100) String assignee) {}
    record Item(@NotBlank @Size(max=100) String name,@Min(1) @Max(1000000) int quantity) {}
    record Allocation(@NotNull UUID item,@Min(1) @Max(1000000) int quantity) {}
    record Returns(@Min(0) @Max(1000000) int returned,@Min(0) @Max(1000000) int damaged,
                   @Min(0) @Max(1000000) int missing,@Min(0) @Max(1000000) int consumed) {}

    private void authorize(Principal principal) {
        String[] ids = principal.getName().split(":");
        db.queryForMap("select set_config('aavsar.user_id',?,true),set_config('aavsar.tenant_id',?,true)",ids[0],ids[1]);
        if (!Boolean.TRUE.equals(db.queryForObject("select can_manage_venues() and can_manage_enquiries()",Boolean.class)))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private void require(boolean ok) {
        if (!ok) throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    private String lock(Principal principal,UUID id,String... allowed) {
        authorize(principal);
        var stages=db.queryForList("select stage from bookings where id=? for update",String.class,id);
        if (stages.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        require(List.of(allowed).contains(stages.getFirst()));
        return stages.getFirst();
    }

    @ExceptionHandler(DuplicateKeyException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    void duplicate() {}

    @GetMapping
    public Map<String,Object> list(Principal principal) {
        authorize(principal);
        return Map.of("bookings",db.queryForList("""
            select b.id,b.enquiry_id,b.event_name,b.guests,b.stage,c.name as customer,c.phone,
                   to_char(b.starts,'YYYY-MM-DD"T"HH24:MI') as starts,
                   to_char(b.ends,'YYYY-MM-DD"T"HH24:MI') as ends,
                   q.currency,q.offered_total as agreed,
                   coalesce((select sum(p.amount) from payments p where p.quote_id=q.id),0) as paid,
                   (select string_agg(v.name || ' / ' || h.name,', ' order by h.name)
                    from booking_spaces s join halls h on h.id=s.hall_id join venues v on v.id=h.venue_id
                    where s.booking_id=b.id) as spaces
            from bookings b join enquiries e on e.id=b.enquiry_id join customers c on c.id=e.customer_id
            left join quotations q on q.enquiry_id=e.id and q.accepted_at is not null
            order by b.starts desc,b.id
            """),"tasks",db.queryForList("select id,booking_id,title,assignee,done from booking_tasks order by title"),
            "items",db.queryForList("select id,name,quantity,category,unit,minimum,unit_cost from stock_items order by name"),
            "stock",db.queryForList("""
                select s.booking_id,s.item_id,i.name,s.quantity,s.issued_at,s.settled_at,s.released_at,
                       s.returned,s.damaged,s.missing,s.consumed
                from booking_stock s join stock_items i on i.id=s.item_id order by i.name
                """),
            "suppliers",db.queryForList("select id,name,contact from stock_suppliers order by name"),
            "recoveries",db.queryForList("select booking_id,item_id,kind,quantity,recorded_at from stock_recoveries order by recorded_at desc"),
            "history",db.queryForList("select booking_id,stage,changed_at from booking_history order by changed_at"));
    }

    @PostMapping("/{id}/stage")
    public void advance(Principal principal,@PathVariable UUID id,@Valid @RequestBody Step step) {
        var stages=List.of("Confirmed","Preparing","In progress","Completed","Closed");
        var current=lock(principal,id,"Confirmed","Preparing","In progress","Completed");
        require(stages.indexOf(current)+1==stages.indexOf(step.stage()));
        if (step.stage().equals("In progress")) {
            require(Boolean.TRUE.equals(db.queryForObject("""
                select not exists(select from booking_tasks where booking_id=? and not done)
                   and not exists(select from booking_stock where booking_id=? and issued_at is null and released_at is null)
                """,Boolean.class,id,id)));
        }
        if (step.stage().equals("Closed")) {
            require(Boolean.TRUE.equals(db.queryForObject("""
                select exists(select from bookings b join quotations q on q.enquiry_id=b.enquiry_id
                    where b.id=? and q.accepted_at is not null and q.offered_total=
                    coalesce((select sum(amount) from payments where quote_id=q.id),0))
                and not exists(select from booking_stock where booking_id=? and settled_at is null and released_at is null)
                """,Boolean.class,id,id)));
        }
        db.update("update bookings set stage=? where id=?",step.stage(),id);
        db.update("insert into booking_history(booking_id,stage) values (?,?)",id,step.stage());
    }

    @PostMapping("/{id}/tasks")
    public void task(Principal principal,@PathVariable UUID id,@Valid @RequestBody Task task) {
        lock(principal,id,"Confirmed","Preparing");
        db.update("insert into booking_tasks(booking_id,title,assignee) values (?,?,?)",id,task.title().strip(),task.assignee().strip());
    }

    @PutMapping("/{id}/tasks/{task}")
    public void finish(Principal principal,@PathVariable UUID id,@PathVariable UUID task,@RequestParam boolean done) {
        lock(principal,id,"Confirmed","Preparing");
        require(db.update("update booking_tasks set done=? where id=? and booking_id=?",done,task,id)==1);
    }

    @PostMapping("/items")
    public void item(Principal principal,@Valid @RequestBody Item item) {
        authorize(principal);
        db.update("insert into stock_items(name,quantity) values (?,?)",item.name().strip(),item.quantity());
    }

    record Details(@NotBlank @Size(max=60) String category, @NotBlank @Size(max=24) String unit,
                   @Min(0) @Max(1000000) int minimum, @PositiveOrZero @Digits(integer=10,fraction=2) BigDecimal cost) {}
    record Supplier(@NotBlank @Size(max=100) String name, @Size(max=120) String contact) {}
    record Recovery(@NotNull @Pattern(regexp="damaged|missing") String kind,
                    @Min(1) @Max(1000000) int quantity, @Min(0) @Max(1000000) int previous) {}

    @PostMapping("/items/{item}/details")
    public void details(Principal principal, @PathVariable UUID item, @Valid @RequestBody Details d) {
        authorize(principal);
        require(db.update("update stock_items set category=?,unit=?,minimum=?,unit_cost=? where id=?",
                d.category().strip(),d.unit().strip(),d.minimum(),d.cost(),item)==1);
    }

    @PostMapping("/suppliers")
    public void supplier(Principal principal, @Valid @RequestBody Supplier s) {
        authorize(principal);
        db.update("insert into stock_suppliers(name,contact) values (?,?)",s.name().strip(),s.contact());
    }

    @PostMapping("/{booking}/stock/{item}/recover")
    public void recover(Principal principal, @PathVariable UUID booking, @PathVariable UUID item,
                        @Valid @RequestBody Recovery r) {
        authorize(principal);
        lockItem(item);
        require(db.update("""
            insert into stock_recoveries(booking_id,item_id,kind,quantity,previous)
            select booking_id,item_id,?,?,? from booking_stock
            where booking_id=? and item_id=? and settled_at is not null
              and case when ?='damaged' then damaged else missing end >= ?
              and (select coalesce(sum(quantity),0) from stock_recoveries
                   where booking_id=? and item_id=? and kind=?)=?
            """,r.kind(),r.quantity(),r.previous(),booking,item,r.kind(),r.quantity()+r.previous(),
                booking,item,r.kind(),r.previous())==1);
        require(db.update("update stock_items set quantity=quantity+? where id=? and quantity<=?",
                r.quantity(),item,Integer.MAX_VALUE-r.quantity())==1);
    }

    record Delivery(@NotBlank @Size(max=100) String reference, @Min(1) @Max(1000000) int quantity,
                    UUID supplier, @PositiveOrZero @Digits(integer=10,fraction=2) BigDecimal purchaseCost) {}

    @GetMapping("/receipts")
    public List<Map<String,Object>> receipts(Principal principal) {
        authorize(principal);
        return db.queryForList("select item_id,reference,quantity,received_at,supplier_id,purchase_cost from stock_receipts order by received_at desc");
    }

    @PostMapping("/items/{item}/receive")
    public void receive(Principal principal, @PathVariable UUID item, @Valid @RequestBody Delivery delivery) {
        authorize(principal);
        lockItem(item);
        if (delivery.supplier()!=null)
            require(!db.queryForList("select id from stock_suppliers where id=?", delivery.supplier()).isEmpty());
        db.update("insert into stock_receipts(item_id,reference,quantity,supplier_id,purchase_cost) values (?,?,?,?,?)",
                item,delivery.reference().strip(),delivery.quantity(),delivery.supplier(),delivery.purchaseCost());
        require(db.update("update stock_items set quantity=quantity+? where id=? and quantity<=?",
                delivery.quantity(),item,Integer.MAX_VALUE-delivery.quantity())==1);
    }

    private void lockItem(UUID item) {
        require(!db.queryForList("select id from stock_items where id=? for update",item).isEmpty());
    }

    @PostMapping("/{id}/reserve")
    public void reserve(Principal principal,@PathVariable UUID id,@Valid @RequestBody Allocation a) {
        lock(principal,id,"Confirmed","Preparing");
        lockItem(a.item());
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
            """,Boolean.class,id,a.item(),a.quantity(),a.item())));
        require(db.update("""
            insert into booking_stock(booking_id,item_id,quantity) values (?,?,?)
            on conflict (tenant_id,booking_id,item_id) do update set quantity=excluded.quantity,released_at=null
            where booking_stock.released_at is not null
            """,id,a.item(),a.quantity())==1);
    }

    @PostMapping("/{id}/stock/{item}/issue")
    public void issue(Principal principal,@PathVariable UUID id,@PathVariable UUID item) {
        lock(principal,id,"Preparing");
        lockItem(item);
        require(db.update("""
            update booking_stock set issued_at=clock_timestamp()
            where booking_id=? and item_id=? and issued_at is null and released_at is null
              and quantity <= (select quantity from stock_items where id=?) -
                (select coalesce(sum(quantity),0) from booking_stock where item_id=? and issued_at is not null and settled_at is null)
            """,id,item,item,item)==1);
    }

    @PostMapping("/{id}/stock/{item}/release")
    public void release(Principal principal,@PathVariable UUID id,@PathVariable UUID item) {
        lock(principal,id,"Confirmed","Preparing");
        require(db.update("update booking_stock set released_at=now() where booking_id=? and item_id=? and issued_at is null and released_at is null",id,item)==1);
    }

    @PostMapping("/{id}/stock/{item}/return")
    public void reconcile(Principal principal,@PathVariable UUID id,@PathVariable UUID item,@Valid @RequestBody Returns r) {
        lock(principal,id,"Preparing","In progress","Completed");
        lockItem(item);
        int unavailable=r.damaged()+r.missing()+r.consumed();
        require(db.update("""
            update booking_stock set returned=?,damaged=?,missing=?,consumed=?,settled_at=clock_timestamp()
            where booking_id=? and item_id=? and issued_at is not null and settled_at is null and quantity=?
            """,r.returned(),r.damaged(),r.missing(),r.consumed(),id,item,unavailable+r.returned())==1);
        db.update("update stock_items set quantity=quantity-? where id=?",unavailable,item);
    }
}
