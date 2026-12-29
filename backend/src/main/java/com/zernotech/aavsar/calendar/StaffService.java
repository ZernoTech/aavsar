package com.zernotech.aavsar.calendar;

import static com.zernotech.aavsar.calendar.BookingAccess.require;

import jakarta.validation.constraints.*;
import java.security.Principal;
import java.util.Locale;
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
class StaffService {
    private final JdbcTemplate db;
    private final BookingAccess access;

    StaffService(JdbcTemplate db, BookingAccess access) {
        this.db = db;
        this.access = access;
    }

    record Staff(@NotBlank @Size(max = 100) String name, @NotBlank @Size(max = 80) String job,
                 @NotNull @Size(max = 24) String phone) {}

    record RoleChange(@NotBlank String expected, @NotBlank String role) {}

    record BusinessRole(@NotBlank @Size(max = 50) String name, boolean team, boolean stock, boolean collections,
                        Boolean bookings, Boolean quotations, Boolean manageStages) {}

    public void createRole(Principal principal, BusinessRole role) {
        access.authorize(principal);
        String name = role.name().strip().replaceAll("\\s+", " ");
        if (name.length()<2 || Set.of("owner", "staff", "event manager", "stock viewer", "accounts viewer")
                .contains(name.toLowerCase(Locale.ROOT)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        boolean manageStages = Boolean.TRUE.equals(role.manageStages());
        boolean bookings = manageStages || Boolean.TRUE.equals(role.bookings());
        require(db.update("""
            insert into business_roles(name,team,stock,collections,bookings,quotations,manage_stages) values(?,?,?,?,?,?,?)
            on conflict do nothing
            """, name, role.team(), role.stock(), role.collections(), bookings,
                Boolean.TRUE.equals(role.quotations()), manageStages) == 1);
    }

    record PermissionEdit(@Min(1) int revision, @NotNull Boolean team, @NotNull Boolean stock,
                          @NotNull Boolean collections, @NotNull Boolean archived,
                          @NotNull Boolean bookings, @NotNull Boolean quotations, @NotNull Boolean manageStages) {}

    public void editPermissions(Principal principal, UUID code, PermissionEdit edit) {
        access.authorize(principal);
        require(db.update("""
            update business_roles set team=?,stock=?,collections=?,archived=?,bookings=?,quotations=?,manage_stages=?
            where code=? and revision=? and not archived
            """, edit.team(), edit.stock(), edit.collections(), edit.archived(),
                edit.bookings() || edit.manageStages(), edit.quotations(), edit.manageStages(), code.toString(), edit.revision()) == 1);
    }

    public Map<String, Object> security(Principal principal) {
        access.authorize(principal);
        return Map.of("custom", db.queryForList("select code,name,team,stock,collections,revision,archived,bookings,quotations,manage_stages as \"manageStages\" from business_roles order by name"),
            "edits", db.queryForList("select code,actor,before_flags,after_flags,happened_at from role_edits order by happened_at desc limit 50"),
            "members", db.queryForList("""
            select s.id,s.name,s.job,s.active,a.login_id,a.access_state,coalesce(r.access_role,'STAFF') as role
            from venue_staff s left join public.staff_roles() r on r.person=s.id
            left join lateral public.manage_staff_access(s.id,'status') a on true
            order by s.active desc,s.name,s.id
            """),
            "activity", db.queryForList("""
            select s.name,e.staff_id,e.actor,e.happened_at from staff_session_events e
            join venue_staff s on s.id=e.staff_id and s.tenant_id=e.tenant_id
            order by e.happened_at desc limit 50
            """),
            "history", db.queryForList("""
            select s.name,h.staff_id,h.actor,h.old_role,h.new_role,h.changed_at
            from staff_role_history h join venue_staff s on s.id=h.staff_id and s.tenant_id=h.tenant_id
            order by h.changed_at desc limit 50
            """));
    }

    public void signOutStaff(Principal principal, UUID id) {
        access.authorize(principal);
        require(Boolean.TRUE.equals(db.queryForObject("select public.end_staff_sessions(?)", Boolean.class, id)));
    }

    public void changeRole(Principal principal, UUID id, RoleChange changes) {
        access.authorize(principal);
        if (!Set.of("STAFF", "EVENT_MANAGER", "STOCK_VIEWER", "ACCOUNTS_VIEWER").contains(changes.role())
                && !changes.role().matches("[0-9a-f-]{36}"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        require(Boolean.TRUE.equals(db.queryForObject("select public.set_staff_role(?,?,?)",
                Boolean.class, id, changes.expected(), changes.role())));
    }

    public Map<String, Object> changeAccess(Principal principal, UUID id, String action) {
        access.authorize(principal);
        require(Set.of("invite", "revoke").contains(action));
        return db.queryForList("select * from public.manage_staff_access(?,?)", id, action)
                .stream().findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
    }

    public void createStaff(Principal principal, Staff member) {
        access.authorize(principal);
        db.update("insert into venue_staff(name,job,phone) values (?,?,?)",
                member.name().strip(), member.job().strip(), member.phone().strip());
    }

    public void editStaff(Principal principal, UUID id, Staff member) {
        access.authorize(principal);
        require(db.update("update venue_staff set name=?,job=?,phone=? where id=?",
                member.name().strip(), member.job().strip(), member.phone().strip(), id) == 1);
    }

    public void setActive(Principal principal, UUID id, boolean active) {
        access.authorize(principal);
        require(!db.queryForList("select id from venue_staff where id=? for update", id).isEmpty());
        if (!active) require(db.queryForList("""
                select t.id from booking_tasks t join bookings b on b.id=t.booking_id
                where t.staff_id=? and not t.done and b.stage in ('Confirmed','Preparing')
                """, id).isEmpty());
        db.update("update venue_staff set active=? where id=?", active, id);
    }
}
