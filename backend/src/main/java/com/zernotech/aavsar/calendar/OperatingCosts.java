package com.zernotech.aavsar.calendar;

import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.web.server.ResponseStatusException;

/** Called inside the owner's tenant-scoped booking transaction. */
final class OperatingCosts {
    enum Frequency { Once, Monthly, Yearly }
    enum Category { Rent, Salaries, Utilities, Maintenance, Insurance, Marketing, Administration, Other }
    record Entry(@NotNull UUID id, @NotNull Category category, @NotBlank @Size(max=160) String description,
                 @NotNull @Size(max=100) String payee, @NotNull @Pattern(regexp="INR|PKR|USD|AED|GBP|EUR") String currency,
                 @NotNull @Positive @Digits(integer=14,fraction=2) BigDecimal amount,
                 @NotNull LocalDate first, @NotNull Frequency frequency, LocalDate last) {}
    record Occurrence(UUID id,String category,String description,String payee,String currency,
                      BigDecimal amount,String date,String frequency) {}
    record Statement(String currency,BigDecimal sales,BigDecimal direct,int missing,BigDecimal overhead,
                     BigDecimal contribution,BigDecimal profit) {}
    private static final class Totals {
        BigDecimal sales=BigDecimal.ZERO, direct=BigDecimal.ZERO, overhead=BigDecimal.ZERO;
        int missing;
        Statement statement(String currency) {
            BigDecimal contribution=missing==0?sales.subtract(direct):null;
            return new Statement(currency,sales,direct,missing,overhead,contribution,
                contribution==null?null:contribution.subtract(overhead));
        }
    }

    static void save(JdbcTemplate db,Entry e) {
        if(e.first().getYear()<1 || e.first().getYear()>9999 || (e.last()!=null &&
                (e.last().isBefore(e.first()) || e.last().getYear()>9999 || e.frequency()==Frequency.Once)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        db.update("""
            insert into operating_expenses(id,category,description,payee,currency,amount,first_date,frequency,last_date)
            values(?,?,?,?,?,?,?,?,?)
            """,e.id(),e.category().name(),e.description().strip(),e.payee().strip(),e.currency(),
            e.amount(),e.first(),e.frequency().name(),e.last());
    }

    static Map<String,Object> report(JdbcTemplate db, ReportPeriod period) {
        Map<String,Totals> totals=new TreeMap<>();
        db.query("""
            select q.currency,sum(q.offered_total) as sales,coalesce(sum(b.direct_cost),0) as direct,
                   count(*) filter(where b.direct_cost is null) as missing
            from bookings b join quotations q on q.tenant_id=b.tenant_id and q.enquiry_id=b.enquiry_id
            where b.stage='Closed' and q.accepted_at is not null and b.starts>=? and b.starts<?
            group by q.currency
            """,r->{
                Totals t=totals.computeIfAbsent(r.getString("currency"),k->new Totals());
                t.sales=r.getBigDecimal("sales");
                t.direct=r.getBigDecimal("direct");
                t.missing=r.getInt("missing");
            }, period.start(), period.endExclusive());
        return withOverhead(db, period, totals, true);
    }

    // The full booking report has already loaded the closed sales in this period.
    static Map<String,Object> summary(JdbcTemplate db, ReportPeriod period, List<Map<String,Object>> costs) {
        Map<String,Totals> totals = new TreeMap<>();
        for (var cost : costs) {
            var t = totals.computeIfAbsent((String) cost.get("currency"), key -> new Totals());
            t.sales = t.sales.add((BigDecimal) cost.get("sales"));
            var direct = (BigDecimal) cost.get("direct_cost");
            if (direct == null) t.missing++;
            else t.direct = t.direct.add(direct);
        }
        return withOverhead(db, period, totals, false);
    }

    private static Map<String,Object> withOverhead(JdbcTemplate db, ReportPeriod period,
                                                   Map<String,Totals> totals, boolean detail) {
        LocalDate from = period.from();
        LocalDate to = period.to();
        List<Occurrence> rows=new ArrayList<>();
        Map<String,Map<String,BigDecimal>> categories=new TreeMap<>();
        db.query("""
            select * from operating_expenses where first_date<=? and (last_date is null or last_date>=?)
            and (stop_before is null or stop_before>?) and (frequency<>'Once' or first_date>=?)
            order by first_date,id
            """, (RowCallbackHandler) r -> {
                LocalDate first=r.getObject("first_date",LocalDate.class);
                LocalDate last=r.getObject("last_date",LocalDate.class);
                LocalDate stop=r.getObject("stop_before",LocalDate.class);
                Frequency freq=Frequency.valueOf(r.getString("frequency"));
                String currency=r.getString("currency"), category=r.getString("category");
                BigDecimal amount=r.getBigDecimal("amount");
                // Always anchor to the original day so 31 Jan -> 28 Feb -> 31 Mar.
                for(YearMonth m=YearMonth.from(from); !m.isAfter(YearMonth.from(to)); m=m.plusMonths(1)) {
                    if(freq==Frequency.Once && !m.equals(YearMonth.from(first))) continue;
                    if(freq==Frequency.Yearly && m.getMonth()!=first.getMonth()) continue;
                    LocalDate date=m.atDay(Math.min(first.getDayOfMonth(),m.lengthOfMonth()));
                    if(date.isBefore(first)||date.isBefore(from)||date.isAfter(to)
                        ||(last!=null && date.isAfter(last))||(stop!=null && !date.isBefore(stop))) continue;
                    Totals t=totals.computeIfAbsent(currency,k->new Totals());
                    t.overhead=t.overhead.add(amount);
                    categories.computeIfAbsent(currency,k->new TreeMap<>()).merge(category,amount,BigDecimal::add);
                    if(detail) rows.add(new Occurrence(r.getObject("id",UUID.class),category,r.getString("description"),
                        r.getString("payee"),currency,amount,date.toString(),freq.name()));
                }
            },to,from,from,from);
        rows.sort(Comparator.comparing(Occurrence::date).reversed());
        var result=new LinkedHashMap<String,Object>();
        result.put("statements",totals.entrySet().stream().map(e->e.getValue().statement(e.getKey())).toList());
        result.put("categories",categories);
        if(detail) {
            result.put("rows",rows);
            result.put("register",db.queryForList("""
                select id,category,description,payee,currency,amount,frequency,first_date::text as first,
                    last_date::text as last,stop_before::text as stop
                from operating_expenses order by created_at desc
                """));
        }
        return result;
    }
}
