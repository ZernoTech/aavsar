package com.zernotech.aavsar.calendar;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.util.*;
import java.time.LocalDate;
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
    record Task(@NotBlank @Size(max=160) String title,@NotNull UUID staffId, LocalDate dueOn) {}
    record Staff(@NotBlank @Size(max=100) String name, @NotBlank @Size(max=80) String job,
                 @NotNull @Size(max=24) String phone) {}
    record Assignment(@NotNull UUID staffId, LocalDate dueOn) {}
    record Item(@NotBlank @Size(max=100) String name,@Min(1) @Max(1000000) int quantity, @Size(max=60) String category) {}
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

    record EventCost(@NotNull @PositiveOrZero @Digits(integer=14,fraction=2) BigDecimal amount,
                     @NotNull @Min(0) Integer revision) {}

    @PutMapping("/{id}/cost")
    public void recordCost(Principal principal,@PathVariable UUID id,@Valid @RequestBody EventCost cost) {
        lock(principal,id,"Closed");
        require(db.update("""
            update bookings b set direct_cost=?,cost_revision=cost_revision+1
            where b.id=? and b.cost_revision=?
                and not exists(select from event_expenses x where x.tenant_id=b.tenant_id and x.booking_id=b.id)
                and exists(
                select from quotations q where q.enquiry_id=b.enquiry_id and q.accepted_at is not null)
            """,cost.amount(),id,cost.revision())==1);
    }

    enum Category { Labour, Utilities, Decoration, Cleaning, Transport, Supplies, EquipmentRental, Catering, Other }
    record ExpenseLine(@NotNull LocalDate date,@NotNull Category category,
                       @NotNull @Size(max=100) String payee,@NotNull @Size(max=200) String description,
                       @NotNull @Positive @Digits(integer=14,fraction=2) BigDecimal amount) {}
    record Expenses(@NotNull @Min(0) Integer revision,@NotEmpty @Size(max=100) List<@NotNull @Valid ExpenseLine> lines) {}

    @GetMapping("/expenses")
    public List<Map<String,Object>> costedBookings(Principal principal) {
        authorize(principal);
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

    @GetMapping("/{id}/expenses")
    public List<Map<String,Object>> expenseHistory(Principal principal,@PathVariable UUID id) {
        authorize(principal);
        return db.queryForList("""
            select revision,to_char(incurred_on,'YYYY-MM-DD') as date,replace(category,' ','') as category,
                   payee,description,amount,previous_total,recorded_at,recorded_by
            from event_expenses where booking_id=? order by revision desc,line_no
            """,id);
    }

    @PutMapping("/{id}/expenses")
    public void saveExpenses(Principal principal,@PathVariable UUID id,@Valid @RequestBody Expenses form) {
        lock(principal,id,"Closed");
        BigDecimal total=form.lines().stream().map(ExpenseLine::amount).reduce(BigDecimal.ZERO,BigDecimal::add);
        if(total.compareTo(new BigDecimal("100000000000000"))>=0 ||
                form.lines().stream().anyMatch(x->x.date().getYear()<1 || x.date().getYear()>9999))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var previous=db.queryForObject("select direct_cost from bookings where id=?",BigDecimal.class,id);
        require(db.update("""
            update bookings b set direct_cost=?,cost_revision=cost_revision+1
            where b.id=? and b.cost_revision=? and exists(
                select from quotations q where q.tenant_id=b.tenant_id and q.enquiry_id=b.enquiry_id and q.accepted_at is not null)
            """,total,id,form.revision())==1);
        int line=0;
        for(var x:form.lines()) {
            db.update("""
                insert into event_expenses(booking_id,revision,line_no,incurred_on,category,payee,description,amount,previous_total)
                values (?,?,?,?,?,?,?,?,?)
                """,id,form.revision()+1,++line,x.date(),
                x.category()==Category.EquipmentRental?"Equipment rental":x.category().name(),
                x.payee().strip(),x.description().strip(),x.amount(),previous);
        }
    }

    @PostMapping("/operating")
    public void addOperating(Principal principal,@Valid @RequestBody OperatingCosts.Entry entry) {
        authorize(principal);
        OperatingCosts.save(db,entry);
    }

    @PutMapping("/operating/{id}/stop")
    public void stopOperating(Principal principal,@PathVariable UUID id,@RequestParam LocalDate effective) {
        authorize(principal);
        if(effective.getYear()<1 || effective.getYear()>9999) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        require(db.update("""
            update operating_expenses set stop_before=?,changed_by=aavsar_user_id(),changed_at=clock_timestamp()
            where id=? and stop_before is null and first_date<=? and (last_date is null or last_date>=?)
                and (frequency<>'Once' or first_date=?)
            """,effective,id,effective,effective,effective)==1);
    }

    @GetMapping("/operating")
    @Transactional(readOnly=true, isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Map<String,Object> operating(Principal principal,@RequestParam LocalDate from,@RequestParam LocalDate to) {
        authorize(principal);
        if(to.isBefore(from)||to.isAfter(from.plusDays(365))||from.getYear()<2||to.getYear()>9999)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return OperatingCosts.report(db,from,to,true);
    }

    @GetMapping("/reports")
    @Transactional(readOnly=true, isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Map<String,Object> reports(Principal principal, @RequestParam LocalDate from, @RequestParam LocalDate to,
            @RequestParam(defaultValue="false") boolean summary) {
        authorize(principal);
        long days=java.time.temporal.ChronoUnit.DAYS.between(from,to)+1;
        if (days<1 || days>366 || from.getYear()<2 || to.getYear()>9999)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var start=from.atStartOfDay();
        var end=to.plusDays(1).atStartOfDay();
        var result=new LinkedHashMap<String,Object>();
        result.put("days",days);
        result.put("conversion",db.queryForList("""
            select e.source,count(*) as enquiries,
                count(*) filter(where exists(select from bookings b
                    where b.enquiry_id=e.id and b.cancelled_at is null)) as converted
            from enquiries e where (e.created_at at time zone 'Asia/Kolkata')::date between ? and ?
            group by e.source order by enquiries desc,e.source
            """,from,to));
        result.put("trend",db.queryForList("""
            with bounds as (select ?::date as lo,?::date as hi,?::date as prev_lo,?::date as prev_hi),
            months as (select generate_series(date_trunc('month',lo::timestamp),
                date_trunc('month',hi::timestamp),interval '1 month')::date as m from bounds),
            ledger as (
                select p.received_on as day,q.currency,p.amount as cash,0 as sales
                from payments p join quotations q on q.id=p.quote_id cross join bounds
                where p.received_on between prev_lo and hi
                union all
                select b.starts::date,q.currency,0,q.offered_total from bookings b
                join quotations q on q.enquiry_id=b.enquiry_id and q.accepted_at is not null cross join bounds
                where b.stage='Closed' and b.starts::date between prev_lo and hi
            ), periods as (
                select currency,date_trunc('month',day::timestamp)::date as month_start,
                    sum(cash) filter(where day between lo and hi) as cash,
                    sum(cash) filter(where day between prev_lo and prev_hi) as prior,
                    sum(sales) filter(where day between lo and hi) as sales,
                    sum(sales) filter(where day between prev_lo and prev_hi) as prior_sales
                from ledger cross join bounds where day between lo and hi or day between prev_lo and prev_hi
                group by currency,month_start
            )
            select c.currency,to_char(m,'YYYY-MM') as month,coalesce(a.cash,0) as collected,
                coalesce(y.prior,0) as previous,coalesce(a.sales,0) as sales,coalesce(y.prior_sales,0) as previous_sales
            from months cross join (select distinct currency from periods) c
            left join periods a on a.currency=c.currency and a.month_start=m
            left join periods y on y.currency=c.currency and y.month_start=m-interval '1 year'
            order by c.currency,m
            """,from,to,from.minusYears(1),to.minusYears(1)));
        if(summary) {
            result.put("bookings",db.queryForObject("""
                select count(*) from bookings where cancelled_at is null and starts<? and ends>?
                """,Long.class,end,start));
            return result;
        }
        result.put("operating",OperatingCosts.report(db,from,to,false));
        result.put("costs",db.queryForList("""
            select b.id,b.event_name,to_char(b.starts,'YYYY-MM-DD') as event_date,q.currency,
                q.offered_total as sales,b.direct_cost,b.cost_revision,q.offered_total-b.direct_cost as contribution,
                exists(select from event_expenses x where x.tenant_id=b.tenant_id and x.booking_id=b.id) as itemised,
                (select string_agg(v.name||' / '||h.name,' + ' order by h.id)
                    from booking_spaces bs join halls h on h.id=bs.hall_id join venues v on v.id=h.venue_id
                    where bs.booking_id=b.id) as spaces,
                (select string_agg(distinct rp.name||' #'||left(rp.id::text,8), ' + ')
                    from jsonb_array_elements(q.snapshot->'items') line
                    join rental_packages rp on rp.id::text=line->>'product') as packages
            from bookings b join quotations q on q.enquiry_id=b.enquiry_id and q.accepted_at is not null
            where b.stage='Closed' and b.starts>=? and b.starts<? order by b.starts,b.id
            """,start,end));
        result.put("events",db.queryForList("""
            select b.id,b.event_name,b.stage,b.guests,to_char(b.starts,'YYYY-MM-DD HH24:MI') as starts,
                   to_char(b.ends,'YYYY-MM-DD HH24:MI') as ends,
                   (select string_agg(h.name,', ' order by h.name) from booking_spaces s
                    join halls h on h.id=s.hall_id where s.booking_id=b.id) as spaces,
                   q.currency,q.offered_total as agreed,
                   q.offered_total-coalesce((select sum(amount) from payments where quote_id=q.id),0) as balance
            from bookings b left join quotations q on q.enquiry_id=b.enquiry_id
                and q.accepted_at is not null and b.stage<>'Cancelled'
            where b.starts<? and b.ends>? order by b.starts,b.id
            """,end,start));
        result.put("collections",db.queryForList("""
            select q.currency,p.method,count(*) as receipts,sum(p.amount) as amount
            from payments p join quotations q on q.id=p.quote_id
            where p.received_on between ? and ? group by q.currency,p.method order by q.currency,amount desc
            """,from,to));
        result.put("totals",db.queryForList("""
            with ledger as (
                select q.currency,0 as agreed,0 as balance,p.amount as collected
                from payments p join quotations q on q.id=p.quote_id where p.received_on between ? and ?
                union all
                select q.currency,q.offered_total,
                       q.offered_total-coalesce((select sum(amount) from payments where quote_id=q.id),0),0
                from bookings b join quotations q on q.enquiry_id=b.enquiry_id and q.accepted_at is not null
                where b.starts<? and b.ends>? and b.stage<>'Cancelled'
            )
            select currency,sum(agreed) as agreed,sum(balance) as balance,sum(collected) as collected
            from ledger group by currency order by currency
            """,from,to,end,start));
        result.put("spaces",db.queryForList("""
            select v.name as venue,h.name,h.active,
                   round(coalesce(sum(extract(epoch from least(s.ends,?)-greatest(s.starts,?)))
                       filter (where s.booking_id is not null),0)/3600,2) as hours
            from halls h join venues v on v.id=h.venue_id
            left join booking_spaces s on s.hall_id=h.id and not s.released and s.starts<? and s.ends>?
            group by v.name,h.name,h.active,h.id order by hours desc,v.name,h.name
            """,end,start,end,start));
        result.put("inventory",db.queryForList("""
            select i.name,i.unit,sum(s.quantity) as allocated,
                   sum(case when s.issued_at is not null and s.settled_at is null then s.quantity else 0 end) as out,
                   sum(s.returned) as returned,sum(s.damaged) as damaged,sum(s.missing) as missing,sum(s.consumed) as consumed
            from booking_stock s join bookings b on s.booking_id=b.id join stock_items i on i.id=s.item_id
            where b.starts<? and b.ends>? and b.stage<>'Cancelled' and s.released_at is null
            group by i.id,i.name,i.unit order by i.name
            """,end,start));
        result.put("team",db.queryForList("""
            select coalesce(m.name,t.assignee) as person,left(t.staff_id::text,6) as code,
                   count(*) as assigned,count(*) filter(where t.done) as completed,
                   count(*) filter(where not t.done and t.due_on < (now() at time zone 'Asia/Kolkata')::date) as overdue
            from booking_tasks t join bookings b on b.id=t.booking_id left join venue_staff m on m.id=t.staff_id
            where b.starts<? and b.ends>? and b.stage<>'Cancelled'
            group by t.staff_id,coalesce(m.name,t.assignee) order by assigned desc,person
            """,end,start));
        return result;
    }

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
            """),"tasks",db.queryForList("""
                select t.id,t.booking_id,t.title,t.staff_id,coalesce(s.name,t.assignee) as assignee,
                       to_char(t.due_on,'YYYY-MM-DD') as due_on,t.done,t.completed_at,
                       (select json_agg(json_build_object('actor',e.actor,'label',e.actor_label,'done',e.done,
                           'at',e.happened_at) order by e.happened_at desc)::text
                        from task_events e where e.tenant_id=t.tenant_id and e.task_id=t.id) as timeline
                from booking_tasks t left join venue_staff s on s.id=t.staff_id and s.tenant_id=t.tenant_id
                order by t.due_on nulls last,t.title
                """),
            "staff",db.queryForList("select s.id,s.name,s.job,s.phone,s.active,a.login_id,a.access_state from venue_staff s left join lateral public.manage_staff_access(s.id,'status') a on true order by active desc,name,id"),
            "items",db.queryForList("select id,name,quantity,category,unit,minimum,unit_cost from stock_items order by name"),
            "stock",db.queryForList("""
                select s.booking_id,s.item_id,i.name,s.quantity,s.issued_at,s.settled_at,s.released_at,
                       s.returned,s.damaged,s.missing,s.consumed
                from booking_stock s join stock_items i on i.id=s.item_id order by i.name
                """),
            "suppliers",db.queryForList("select id,name,contact from stock_suppliers order by name"),
            "recoveries",db.queryForList("select booking_id,item_id,kind,quantity,recorded_at from stock_recoveries order by recorded_at desc"),
            "history",db.queryForList("select h.booking_id,h.stage,h.changed_at,h.staff_actor,s.name as actor_name from booking_history h left join venue_staff s on s.tenant_id=h.tenant_id and s.id=h.staff_actor order by h.changed_at"));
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

    record RoleChange(@NotBlank String expected,@NotBlank String role) {}

    record BusinessRole(@NotBlank @Size(max=50) String name, boolean team, boolean stock, boolean collections, Boolean bookings, Boolean quotations, Boolean manageStages) {}

    @PostMapping("/roles")
    public void createRole(Principal principal,@Valid @RequestBody BusinessRole role) {
        authorize(principal);
        String name=role.name().strip().replaceAll("\\s+"," ");
        if(name.length()<2 || Set.of("owner","staff","event manager","stock viewer","accounts viewer")
                .contains(name.toLowerCase(Locale.ROOT)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        require(db.update("""
            insert into business_roles(name,team,stock,collections,bookings,quotations,manage_stages) values(?,?,?,?,?,?,?)
            on conflict do nothing
            """,name,role.team(),role.stock(),role.collections(),Boolean.TRUE.equals(role.bookings()) || Boolean.TRUE.equals(role.manageStages()),Boolean.TRUE.equals(role.quotations()),Boolean.TRUE.equals(role.manageStages()))==1);
    }

    record PermissionEdit(@Min(1) int revision, @NotNull Boolean team, @NotNull Boolean stock,
                          @NotNull Boolean collections, @NotNull Boolean archived, @NotNull Boolean bookings, @NotNull Boolean quotations, @NotNull Boolean manageStages) {}

    @PutMapping("/roles/{code}")
    public void editPermissions(Principal principal,@PathVariable UUID code,@Valid @RequestBody PermissionEdit edit) {
        authorize(principal);
        require(db.update("""
            update business_roles set team=?,stock=?,collections=?,archived=?,bookings=?,quotations=?,manage_stages=?
            where code=? and revision=? and not archived
            """,edit.team(),edit.stock(),edit.collections(),edit.archived(),edit.bookings() || edit.manageStages(),edit.quotations(),edit.manageStages(),code.toString(),edit.revision())==1);
    }

    @GetMapping("/security")
    public Map<String,Object> security(Principal principal) {
        authorize(principal);
        return Map.of("custom",db.queryForList("select code,name,team,stock,collections,revision,archived,bookings,quotations,manage_stages as \"manageStages\" from business_roles order by name"),
            "edits",db.queryForList("select code,actor,before_flags,after_flags,happened_at from role_edits order by happened_at desc limit 50"),
            "members",db.queryForList("""
            select s.id,s.name,s.job,s.active,a.login_id,a.access_state,coalesce(r.access_role,'STAFF') as role
            from venue_staff s left join public.staff_roles() r on r.person=s.id
            left join lateral public.manage_staff_access(s.id,'status') a on true
            order by s.active desc,s.name,s.id
            """),"activity",db.queryForList("""
            select s.name,e.staff_id,e.actor,e.happened_at from staff_session_events e
            join venue_staff s on s.id=e.staff_id and s.tenant_id=e.tenant_id
            order by e.happened_at desc limit 50
            """),"history",db.queryForList("""
            select s.name,h.staff_id,h.actor,h.old_role,h.new_role,h.changed_at
            from staff_role_history h join venue_staff s on s.id=h.staff_id and s.tenant_id=h.tenant_id
            order by h.changed_at desc limit 50
            """));
    }

    @PostMapping("/staff/{id}/sign-out")
    public void signOutStaff(Principal principal,@PathVariable UUID id) {
        authorize(principal);
        require(Boolean.TRUE.equals(db.queryForObject("select public.end_staff_sessions(?)",Boolean.class,id)));
    }

    @PutMapping("/staff/{id}/role")
    public void role(Principal principal,@PathVariable UUID id,@Valid @RequestBody RoleChange changes) {
        authorize(principal);
        if (!Set.of("STAFF","EVENT_MANAGER","STOCK_VIEWER","ACCOUNTS_VIEWER").contains(changes.role())
                && !changes.role().matches("[0-9a-f-]{36}"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        require(Boolean.TRUE.equals(db.queryForObject("select public.set_staff_role(?,?,?)",
                Boolean.class,id,changes.expected(),changes.role())));
    }

    @PostMapping("/staff/{id}/access")
    public Map<String,Object> access(Principal principal,@PathVariable UUID id,@RequestParam String action) {
        authorize(principal);
        require(Set.of("invite","revoke").contains(action));
        return db.queryForList("select * from public.manage_staff_access(?,?)",id,action)
                .stream().findFirst().orElseThrow(()->new ResponseStatusException(HttpStatus.CONFLICT));
    }

    @PostMapping("/staff")
    public void createStaff(Principal principal, @Valid @RequestBody Staff member) {
        authorize(principal);
        db.update("insert into venue_staff(name,job,phone) values (?,?,?)",
                member.name().strip(),member.job().strip(),member.phone().strip());
    }

    @PutMapping("/staff/{id}")
    public void editStaff(Principal principal, @PathVariable UUID id, @Valid @RequestBody Staff member) {
        authorize(principal);
        require(db.update("update venue_staff set name=?,job=?,phone=? where id=?",
                member.name().strip(),member.job().strip(),member.phone().strip(),id)==1);
    }

    @PutMapping("/staff/{id}/active")
    public void status(Principal principal, @PathVariable UUID id, @RequestParam boolean active) {
        authorize(principal);
        require(!db.queryForList("select id from venue_staff where id=? for update",id).isEmpty());
        if (!active) require(db.queryForList("""
                select t.id from booking_tasks t join bookings b on b.id=t.booking_id
                where t.staff_id=? and not t.done and b.stage in ('Confirmed','Preparing')
                """,id).isEmpty());
        db.update("update venue_staff set active=? where id=?",active,id);
    }

    private String activeName(UUID staff) {
        var names=db.queryForList("select name from venue_staff where id=? and active for update",String.class,staff);
        require(!names.isEmpty());
        return names.getFirst();
    }

    @PutMapping("/{id}/tasks/{task}/assignment")
    public void assign(Principal principal, @PathVariable UUID id, @PathVariable UUID task,
                       @Valid @RequestBody Assignment assignment) {
        lock(principal,id,"Confirmed","Preparing");
        String name=activeName(assignment.staffId());
        require(db.update("""
                update booking_tasks set staff_id=?,assignee=?,due_on=?
                where id=? and booking_id=? and not done
                """,assignment.staffId(),name,assignment.dueOn(),task,id)==1);
    }

    @PostMapping("/{id}/tasks")
    public void task(Principal principal,@PathVariable UUID id,@Valid @RequestBody Task task) {
        lock(principal,id,"Confirmed","Preparing");
        String name=activeName(task.staffId());
        db.update("insert into booking_tasks(booking_id,title,assignee,staff_id,due_on) values (?,?,?,?,?)",
                id,task.title().strip(),name,task.staffId(),task.dueOn());
    }

    @PutMapping("/{id}/tasks/{task}")
    public void finish(Principal principal,@PathVariable UUID id,@PathVariable UUID task,@RequestParam boolean done) {
        lock(principal,id,"Confirmed","Preparing");
        if (!done) {
            var staff=db.queryForList("select staff_id from booking_tasks where id=? and booking_id=? and staff_id is not null",UUID.class,task,id);
            if (!staff.isEmpty()) activeName(staff.getFirst());
        }
        require(db.update("update booking_tasks set done=? where id=? and booking_id=? and done<>?",done,task,id,done)==1);
    }

    @PostMapping("/items")
    public void item(Principal principal,@Valid @RequestBody Item item) {
        authorize(principal);
        UUID id=db.queryForObject("insert into stock_items(name,quantity) values (?,?) returning id",
                UUID.class,item.name().strip(),item.quantity());
        if (item.category()!=null && !item.category().isBlank())
            db.update("update stock_items set category=? where id=?",item.category().strip(),id);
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
