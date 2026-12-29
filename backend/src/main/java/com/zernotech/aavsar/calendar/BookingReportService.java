package com.zernotech.aavsar.calendar;

import java.math.BigDecimal;
import java.security.Principal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@Profile("runtime")
@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
class BookingReportService {
    private final JdbcTemplate db;
    private final BookingAccess access;

    BookingReportService(JdbcTemplate db, BookingAccess access) {
        this.db = db;
        this.access = access;
    }

    public Map<String, Object> operating(Principal principal, LocalDate from, LocalDate to) {
        access.authorize(principal);
        return OperatingCosts.report(db, new ReportPeriod(from, to));
    }

    public Map<String, Object> runReport(Principal principal, LocalDate from, LocalDate to, boolean summary) {
        access.authorize(principal);
        var period = new ReportPeriod(from, to);
        var result = new LinkedHashMap<String, Object>();
        result.put("days", period.days());
        result.put("conversion", conversion(period));
        result.put("trend", trend(period));
        if (summary) {
            result.put("bookings", db.queryForObject("""
                select count(*) from bookings where cancelled_at is null and starts<? and ends>?
                """, Long.class, period.endExclusive(), period.start()));
            return result;
        }
        var ledger = ledger(period);
        var collections = collections(period);
        result.put("operating", OperatingCosts.summary(db, period, ledger.costs()));
        result.put("costs", ledger.costs());
        result.put("events", ledger.events());
        result.put("collections", collections);
        result.put("totals", totals(ledger.events(), collections));
        result.put("spaces", spaces(period));
        result.put("inventory", inventory(period));
        result.put("team", team(period));
        return result;
    }

    private List<Map<String, Object>> conversion(ReportPeriod period) {
        return db.queryForList("""
            select e.source,count(*) as enquiries,
                count(*) filter(where exists(select from bookings b
                    where b.enquiry_id=e.id and b.cancelled_at is null)) as converted
            from enquiries e
            where e.created_at >= (?::timestamp at time zone 'Asia/Kolkata')
              and e.created_at < (?::timestamp at time zone 'Asia/Kolkata')
            group by e.source order by enquiries desc,e.source
            """, period.start(), period.endExclusive());
    }

    private List<Map<String, Object>> trend(ReportPeriod period) {
        return db.queryForList("""
            with bounds as (select ?::date as lo,?::date as hi,?::date as prev_lo,?::date as prev_hi),
            months as (select generate_series(date_trunc('month',lo::timestamp),
                date_trunc('month',hi::timestamp),interval '1 month')::date as m from bounds),
            ledger as (
                select p.received_on as day,q.currency,p.amount as cash,0 as sales
                from payments p join quotations q on q.id=p.quote_id cross join bounds
                where p.received_on between lo and hi or p.received_on between prev_lo and prev_hi
                union all
                select b.starts::date,q.currency,0,q.offered_total from bookings b
                join quotations q on q.enquiry_id=b.enquiry_id and q.accepted_at is not null cross join bounds
                where b.stage='Closed' and (
                    (b.starts>=lo and b.starts<hi+1) or (b.starts>=prev_lo and b.starts<prev_hi+1)
                )
            ), periods as (
                select currency,date_trunc('month',day::timestamp)::date as month_start,
                    sum(cash) filter(where day between lo and hi) as cash,
                    sum(cash) filter(where day between prev_lo and prev_hi) as prior,
                    sum(sales) filter(where day between lo and hi) as sales,
                    sum(sales) filter(where day between prev_lo and prev_hi) as prior_sales
                from ledger cross join bounds
                group by currency,month_start
            )
            select c.currency,to_char(m,'YYYY-MM') as month,coalesce(a.cash,0) as collected,
                coalesce(y.prior,0) as previous,coalesce(a.sales,0) as sales,coalesce(y.prior_sales,0) as previous_sales
            from months cross join (select distinct currency from periods) c
            left join periods a on a.currency=c.currency and a.month_start=m
            left join periods y on y.currency=c.currency and y.month_start=m-interval '1 year'
            order by c.currency,m
            """, period.from(), period.to(), period.from().minusYears(1), period.to().minusYears(1));
    }

    private record Ledger(List<Map<String, Object>> events, List<Map<String, Object>> costs) {}

    private static Map<String, Object> fields(ResultSet row, String... names) throws SQLException {
        var result = new LinkedHashMap<String, Object>();
        for (String name : names) result.put(name, row.getObject(name));
        return result;
    }

    // Keep one row per overlapping event. Aggregate rooms and receipts separately
    // so a multi-space reservation never multiplies its payments.
    private Ledger ledger(ReportPeriod period) {
        var events = new ArrayList<Map<String, Object>>();
        var costs = new ArrayList<Map<String, Object>>();
        db.query("""
            with selected as (
                select b.tenant_id,b.id,b.event_name,b.stage,b.guests,b.starts,b.ends,b.direct_cost,b.cost_revision,
                       q.id as quote_id,q.currency,q.offered_total as agreed,q.snapshot->'items' as items,
                       b.stage='Closed' and b.starts>=? and q.id is not null as in_sales
                from bookings b left join quotations q on q.tenant_id=b.tenant_id and q.enquiry_id=b.enquiry_id
                    and q.accepted_at is not null and b.stage<>'Cancelled'
                where b.starts<? and b.ends>?
            ), rooms as (
                select s.booking_id,string_agg(h.name,', ' order by h.name) as spaces,
                       string_agg(v.name||' / '||h.name,' + ' order by h.id) as locations
                from selected b join booking_spaces s on s.tenant_id=b.tenant_id and s.booking_id=b.id
                join halls h on h.tenant_id=s.tenant_id and h.id=s.hall_id
                join venues v on v.tenant_id=h.tenant_id and v.id=h.venue_id group by s.booking_id
            ), paid as (
                select p.quote_id,sum(p.amount) as amount from selected b
                join payments p on p.tenant_id=b.tenant_id and p.quote_id=b.quote_id group by p.quote_id
            )
            select b.id,b.event_name,b.stage,b.guests,to_char(b.starts,'YYYY-MM-DD HH24:MI') as starts,
                   to_char(b.ends,'YYYY-MM-DD HH24:MI') as ends,r.spaces,b.currency,b.agreed,
                   b.agreed-coalesce(p.amount,0) as balance,b.in_sales,r.locations,
                   to_char(b.starts,'YYYY-MM-DD') as event_date,b.direct_cost,b.cost_revision,
                   b.agreed-b.direct_cost as contribution,
                   case when b.in_sales then exists(select from event_expenses x
                       where x.tenant_id=b.tenant_id and x.booking_id=b.id) end as itemised,
                   case when b.in_sales then (
                       select string_agg(distinct rp.name||' #'||left(rp.id::text,8), ' + ')
                       from jsonb_array_elements(b.items) line
                       join rental_packages rp on rp.id::text=line->>'product'
                   ) end as packages
            from selected b left join rooms r on r.booking_id=b.id left join paid p on p.quote_id=b.quote_id
            order by b.starts,b.id
            """, row -> {
                var event = fields(row, "id", "event_name", "stage", "guests", "starts", "ends",
                        "spaces", "currency", "agreed", "balance");
                events.add(event);
                if (row.getBoolean("in_sales")) {
                    var cost = fields(row, "id", "event_name", "event_date", "currency", "direct_cost",
                            "cost_revision", "contribution", "itemised", "packages");
                    cost.put("sales", event.get("agreed"));
                    cost.put("spaces", row.getString("locations"));
                    costs.add(cost);
                }
            }, period.start(), period.endExclusive(), period.start());
        return new Ledger(events, costs);
    }

    private List<Map<String, Object>> collections(ReportPeriod period) {
        return db.queryForList("""
            select q.currency,p.method,count(*) as receipts,sum(p.amount) as amount
            from payments p join quotations q on q.id=p.quote_id
            where p.received_on between ? and ? group by q.currency,p.method order by q.currency,amount desc
            """, period.from(), period.to());
    }

    private static final class Amounts {
        BigDecimal agreed = BigDecimal.ZERO, balance = BigDecimal.ZERO, collected = BigDecimal.ZERO;
    }

    // Event balances include receipts from any date. Collections follow the
    // receipt date, including advances and payments on cancelled events.
    static List<Map<String, Object>> totals(List<Map<String, Object>> events, List<Map<String, Object>> collections) {
        var totals = new TreeMap<String, Amounts>();
        for (var event : events) {
            if (event.get("currency") == null) continue;
            var t = totals.computeIfAbsent((String) event.get("currency"), key -> new Amounts());
            t.agreed = t.agreed.add((BigDecimal) event.get("agreed"));
            t.balance = t.balance.add((BigDecimal) event.get("balance"));
        }
        for (var receipt : collections) {
            var t = totals.computeIfAbsent((String) receipt.get("currency"), key -> new Amounts());
            t.collected = t.collected.add((BigDecimal) receipt.get("amount"));
        }
        var rows = new ArrayList<Map<String, Object>>();
        totals.forEach((currency, t) -> rows.add(Map.of("currency", currency, "agreed", t.agreed,
                "balance", t.balance, "collected", t.collected)));
        return rows;
    }

    private List<Map<String, Object>> spaces(ReportPeriod period) {
        return db.queryForList("""
            select v.name as venue,h.name,h.active,
                   round(coalesce(sum(extract(epoch from least(s.ends,?)-greatest(s.starts,?)))
                       filter (where s.booking_id is not null),0)/3600,2) as hours
            from halls h join venues v on v.id=h.venue_id
            left join booking_spaces s on s.hall_id=h.id and not s.released and s.starts<? and s.ends>?
            group by v.name,h.name,h.active,h.id order by hours desc,v.name,h.name
            """, period.endExclusive(), period.start(), period.endExclusive(), period.start());
    }

    private List<Map<String, Object>> inventory(ReportPeriod period) {
        return db.queryForList("""
            select i.name,i.unit,sum(s.quantity) as allocated,
                   sum(case when s.issued_at is not null and s.settled_at is null then s.quantity else 0 end) as out,
                   sum(s.returned) as returned,sum(s.damaged) as damaged,sum(s.missing) as missing,sum(s.consumed) as consumed
            from booking_stock s join bookings b on s.booking_id=b.id join stock_items i on i.id=s.item_id
            where b.starts<? and b.ends>? and b.stage<>'Cancelled' and s.released_at is null
            group by i.id,i.name,i.unit order by i.name
            """, period.endExclusive(), period.start());
    }

    private List<Map<String, Object>> team(ReportPeriod period) {
        return db.queryForList("""
            select coalesce(m.name,t.assignee) as person,left(t.staff_id::text,6) as code,
                   count(*) as assigned,count(*) filter(where t.done) as completed,
                   count(*) filter(where not t.done and t.due_on < (now() at time zone 'Asia/Kolkata')::date) as overdue
            from booking_tasks t join bookings b on b.id=t.booking_id left join venue_staff m on m.id=t.staff_id
            where b.starts<? and b.ends>? and b.stage<>'Cancelled'
            group by t.staff_id,coalesce(m.name,t.assignee) order by assigned desc,person
            """, period.endExclusive(), period.start());
    }
}
