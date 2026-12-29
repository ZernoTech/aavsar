package com.zernotech.aavsar.calendar;

import static com.zernotech.aavsar.calendar.BookingAccess.require;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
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
class ExpenseService {
    private final JdbcTemplate db;
    private final BookingAccess access;

    ExpenseService(JdbcTemplate db, BookingAccess access) {
        this.db = db;
        this.access = access;
    }

    record EventCost(@NotNull @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal amount,
                     @NotNull @Min(0) Integer revision) {}

    public void recordCost(Principal principal, UUID id, EventCost cost) {
        access.lockAtStage(principal, id, "Closed");
        require(db.update("""
            update bookings b set direct_cost=?,cost_revision=cost_revision+1
            where b.id=? and b.cost_revision=?
                and not exists(select from event_expenses x where x.tenant_id=b.tenant_id and x.booking_id=b.id)
                and exists(
                select from quotations q where q.enquiry_id=b.enquiry_id and q.accepted_at is not null)
            """, cost.amount(), id, cost.revision()) == 1);
    }

    enum Category { Labour, Utilities, Decoration, Cleaning, Transport, Supplies, EquipmentRental, Catering, Other }
    record ExpenseLine(@NotNull LocalDate date, @NotNull Category category,
                       @NotNull @Size(max = 100) String payee, @NotNull @Size(max = 200) String description,
                       @NotNull @Positive @Digits(integer = 14, fraction = 2) BigDecimal amount) {}
    record Expenses(@NotNull @Min(0) Integer revision, @NotEmpty @Size(max = 100) List<@NotNull @Valid ExpenseLine> lines) {}

    public List<Map<String, Object>> costedBookings(Principal principal) {
        access.authorize(principal);
        return db.queryForList("""
            select b.id,b.event_name,c.name as customer,to_char(b.starts,'YYYY-MM-DD') as event_date,
                   q.currency,q.offered_total as sales,b.direct_cost,b.cost_revision,
                   exists(select from event_expenses x where x.booking_id=b.id and x.tenant_id=b.tenant_id) as itemised
            from bookings b join enquiries e on e.tenant_id=b.tenant_id and e.id=b.enquiry_id
            join customers c on c.tenant_id=e.tenant_id and c.id=e.customer_id
            join quotations q on q.tenant_id=b.tenant_id and q.enquiry_id=b.enquiry_id and q.accepted_at is not null
            where b.stage='Closed' order by b.starts desc,b.id
            """);
    }

    public List<Map<String, Object>> expenseHistory(Principal principal, UUID id) {
        access.authorize(principal);
        return db.queryForList("""
            select revision,to_char(incurred_on,'YYYY-MM-DD') as date,replace(category,' ','') as category,
                   payee,description,amount,previous_total,recorded_at,recorded_by
            from event_expenses where booking_id=? order by revision desc,line_no
            """, id);
    }

    public void saveExpenses(Principal principal, UUID id, Expenses form) {
        access.lockAtStage(principal, id, "Closed");
        BigDecimal total = form.lines().stream().map(ExpenseLine::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (total.compareTo(new BigDecimal("100000000000000")) >= 0 ||
                form.lines().stream().anyMatch(x -> x.date().getYear()<1 || x.date().getYear()>9999))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var previous = db.queryForObject("select direct_cost from bookings where id=?", BigDecimal.class, id);
        require(db.update("""
            update bookings b set direct_cost=?,cost_revision=cost_revision+1
            where b.id=? and b.cost_revision=? and exists(
                select from quotations q where q.tenant_id=b.tenant_id and q.enquiry_id=b.enquiry_id and q.accepted_at is not null)
            """, total, id, form.revision()) == 1);
        int line = 0;
        for (var x:form.lines()) {
            db.update("""
                insert into event_expenses(booking_id,revision,line_no,incurred_on,category,payee,description,amount,previous_total)
                values (?,?,?,?,?,?,?,?,?)
                """, id, form.revision() + 1, ++line, x.date(),
                x.category() == Category.EquipmentRental ? "Equipment rental" : x.category().name(),
                x.payee().strip(), x.description().strip(), x.amount(), previous);
        }
    }

    public void addOperating(Principal principal, OperatingCosts.Entry entry) {
        access.authorize(principal);
        OperatingCosts.save(db, entry);
    }

    public void stopOperating(Principal principal, UUID id, LocalDate effective) {
        access.authorize(principal);
        if (effective.getYear()<1 || effective.getYear()>9999) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        require(db.update("""
            update operating_expenses set stop_before=?,changed_by=aavsar_user_id(),changed_at=clock_timestamp()
            where id=? and stop_before is null and first_date<=? and (last_date is null or last_date>=?)
                and (frequency<>'Once' or first_date=?)
            """, effective, id, effective, effective, effective) == 1);
    }
}
