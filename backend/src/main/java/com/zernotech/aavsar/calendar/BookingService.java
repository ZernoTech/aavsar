package com.zernotech.aavsar.calendar;

import static com.zernotech.aavsar.calendar.BookingAccess.require;

import jakarta.validation.constraints.*;
import java.security.Principal;
import java.time.LocalDate;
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
class BookingService {
    private final JdbcTemplate db;
    private final BookingAccess access;

    BookingService(JdbcTemplate db, BookingAccess access) {
        this.db = db;
        this.access = access;
    }

    private static final Map<String, String> NEXT_STAGE = Map.of(
        "Confirmed", "Preparing",
        "Preparing", "In progress",
        "In progress", "Completed",
        "Completed", "Closed"
    );

    record Step(@NotBlank String stage) {}
    record Task(@NotBlank @Size(max = 160) String title, @NotNull UUID staffId, LocalDate dueOn) {}

    record Assignment(@NotNull UUID staffId, LocalDate dueOn) {}

    public Map<String, Object> list(Principal principal) {
        access.authorize(principal);
        return Map.of("bookings", db.queryForList("""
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
            """),
            "tasks", db.queryForList("""
                select t.id,t.booking_id,t.title,t.staff_id,coalesce(s.name,t.assignee) as assignee,
                       to_char(t.due_on,'YYYY-MM-DD') as due_on,t.done,t.completed_at,
                       (select json_agg(json_build_object('actor',e.actor,'label',e.actor_label,'done',e.done,
                           'at',e.happened_at) order by e.happened_at desc)::text
                        from task_events e where e.tenant_id=t.tenant_id and e.task_id=t.id) as timeline
                from booking_tasks t left join venue_staff s on s.id=t.staff_id and s.tenant_id=t.tenant_id
                order by t.due_on nulls last,t.title
                """),
            "staff", db.queryForList("select s.id,s.name,s.job,s.phone,s.active,a.login_id,a.access_state from venue_staff s left join lateral public.manage_staff_access(s.id,'status') a on true order by active desc,name,id"),
            "items", db.queryForList("select id,name,quantity,category,unit,minimum,unit_cost from stock_items order by name"),
            "stock", db.queryForList("""
                select s.booking_id,s.item_id,i.name,s.quantity,s.issued_at,s.settled_at,s.released_at,
                       s.returned,s.damaged,s.missing,s.consumed
                from booking_stock s join stock_items i on i.id=s.item_id order by i.name
                """),
            "suppliers", db.queryForList("select id,name,contact from stock_suppliers order by name"),
            "recoveries", db.queryForList("select booking_id,item_id,kind,quantity,recorded_at from stock_recoveries order by recorded_at desc"),
            "history", db.queryForList("select h.booking_id,h.stage,h.changed_at,h.staff_actor,s.name as actor_name from booking_history h left join venue_staff s on s.tenant_id=h.tenant_id and s.id=h.staff_actor order by h.changed_at"));
    }

    public void advance(Principal principal, UUID id, Step step) {
        String current = access.lock(principal, id);
        require(step.stage().equals(NEXT_STAGE.get(current)));
        if (step.stage().equals("In progress")) {
            require(Boolean.TRUE.equals(db.queryForObject("""
                select not exists(select from booking_tasks where booking_id=? and not done)
                   and not exists(select from booking_stock where booking_id=? and issued_at is null and released_at is null)
                """, Boolean.class, id, id)));
        }
        if (step.stage().equals("Closed")) {
            require(Boolean.TRUE.equals(db.queryForObject("""
                select exists(select from bookings b join quotations q on q.enquiry_id=b.enquiry_id
                    where b.id=? and q.accepted_at is not null and q.offered_total=
                    coalesce((select sum(amount) from payments where quote_id=q.id),0))
                and not exists(select from booking_stock where booking_id=? and settled_at is null and released_at is null)
                """, Boolean.class, id, id)));
        }
        db.update("update bookings set stage=? where id=?", step.stage(), id);
        db.update("insert into booking_history(booking_id,stage) values (?,?)", id, step.stage());
    }

    private String activeName(UUID staff) {
        var names = db.queryForList("select name from venue_staff where id=? and active for update", String.class, staff);
        require(!names.isEmpty());
        return names.getFirst();
    }

    public void assignTask(Principal principal, UUID id, UUID task, Assignment assignment) {
        access.lockAtStage(principal, id, "Confirmed", "Preparing");
        String name = activeName(assignment.staffId());
        require(db.update("""
                update booking_tasks set staff_id=?,assignee=?,due_on=?
                where id=? and booking_id=? and not done
                """, assignment.staffId(), name, assignment.dueOn(), task, id) == 1);
    }

    public void createTask(Principal principal, UUID id, Task task) {
        access.lockAtStage(principal, id, "Confirmed", "Preparing");
        String name = activeName(task.staffId());
        db.update("insert into booking_tasks(booking_id,title,assignee,staff_id,due_on) values (?,?,?,?,?)",
                id, task.title().strip(), name, task.staffId(), task.dueOn());
    }

    public void setTaskDone(Principal principal, UUID id, UUID task, boolean done) {
        access.lockAtStage(principal, id, "Confirmed", "Preparing");
        if (!done) {
            var staff = db.queryForList("select staff_id from booking_tasks where id=? and booking_id=? and staff_id is not null", UUID.class, task, id);
            if (!staff.isEmpty()) activeName(staff.getFirst());
        }
        require(db.update("update booking_tasks set done=? where id=? and booking_id=? and done<>?", done, task, id, done) == 1);
    }
}
