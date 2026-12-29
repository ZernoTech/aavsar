package com.zernotech.aavsar.calendar;

import java.security.Principal;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.transaction.annotation.Transactional;

import static org.junit.jupiter.api.Assertions.*;

/** Measures service calls including authorization, JDBC and mapping, without HTTP or browser time. */
@SpringBootTest
@EnabledIfEnvironmentVariable(named = "AAVSAR_PERFORMANCE_FIXTURES", matches = "true")
class ReportPerformanceTests {
    @Autowired BookingReportService reports;
    @Autowired CalendarService calendar;
    @Autowired JdbcTemplate db;

    private static Principal owner(int user, int tenant) {
        return new TestingAuthenticationToken(new UUID(0, user) + ":" + new UUID(0, tenant), "", "ROLE_OWNER");
    }

    private static void measure(String name, Runnable call) {
        call.run();
        long[] samples = new long[5];
        for (int i = 0; i < samples.length; i++) {
            long start = System.nanoTime();
            call.run();
            samples[i] = System.nanoTime() - start;
        }
        Arrays.sort(samples);
        System.out.printf("PERF %s median %.2f ms%n", name, samples[2] / 1_000_000.0);
    }

    @Test
    @Transactional
    void cachedQueryRechecksReportPoliciesWhenIdentityChanges() {
        // Use one connection and the same server-side plan for every identity.
        db.execute("set local plan_cache_mode=force_generic_plan");
        db.execute("""
            prepare visible_rows as select tenant_id, count(*) as n from (
                select tenant_id from customers union all select tenant_id from enquiries
                union all select tenant_id from bookings union all select tenant_id from booking_spaces
                union all select tenant_id from quotations union all select tenant_id from payments
                union all select tenant_id from venues union all select tenant_id from halls
            ) visible group by tenant_id
            """);
        try {
            long ownerRows = 1 + 5 * 6000 + 1 + 100; // Customer, event data, venue and rooms
            assertVisibleRows(17, 1, ownerRows);
            assertVisibleRows(17, 2, 0);     // same user, staff at Lake
            assertVisibleRows(18, 2, ownerRows);
            assertVisibleRows(18, 1, 0);     // no membership at Rose
        } finally {
            db.execute("deallocate visible_rows");
        }
    }

    private void assertVisibleRows(int user, int tenant, long count) {
        var tenantId = new UUID(0, tenant);
        db.queryForMap("select set_config('aavsar.user_id',?,true) as u, set_config('aavsar.tenant_id',?,true) as t",
                new UUID(0, user).toString(), tenantId.toString());
        var expected = count == 0 ? List.of() : List.of(Map.of("tenant_id", tenantId, "n", count));
        assertEquals(expected, db.queryForList("execute visible_rows"));
    }

    @Test
    void midnightEnquiriesBelongToTheLocalDay() {
        var rose = owner(17, 1);
        var before = LocalDate.of(2023, 12, 31);
        var first = before.plusDays(1);
        assertEquals(List.of(), reports.runReport(rose, before, before, true).get("conversion"));
        var sources = (List<?>) reports.runReport(rose, first, first, true).get("conversion");
        assertEquals(4L, ((Map<?, ?>) sources.getFirst()).get("converted"));
    }

    @Test
    void monthAcrossTwoBusinesses() {
        var rose = owner(17, 1);
        var lake = owner(18, 2);
        var from = LocalDate.of(2026, 4, 1);
        var to = from.plusDays(29);
        var start = from.atStartOfDay();
        var end = to.plusDays(1).atStartOfDay();
        var events = calendar.calendar(rose, start, end);
        assertEquals(120, events.size());
        assertTrue(events.stream().allMatch(e -> "Rose Hall".equals(e.get("customer"))));
        var hall = (UUID) events.getFirst().get("hall_id");
        var one = new CalendarService.Request(start, end, Set.of(hall));
        assertEquals(30, calendar.check(rose, one).size());
        var halls = events.stream().map(e -> (UUID) e.get("hall_id")).collect(Collectors.toSet());
        var all = new CalendarService.Request(start, end, halls);
        assertEquals(events, calendar.check(rose, all));
        var summary = reports.runReport(rose, from, to, true);
        assertEquals(120L, summary.get("bookings"));
        var trend = (Map<?, ?>) ((List<?>) summary.get("trend")).getFirst();
        for (var key : List.of("sales", "previous_sales", "collected", "previous"))
            assertEquals(120000, ((Number) trend.get(key)).intValue(), key);
        var conversion = (Map<?, ?>) ((List<?>) summary.get("conversion")).getFirst();
        assertEquals(120L, conversion.get("converted"));
        var other = reports.runReport(lake, from, to, false);
        var rows = (List<?>) other.get("events");
        assertEquals(120, rows.size());
        assertTrue(rows.stream().allMatch(e -> ((Map<?, ?>) e).get("event_name").toString().startsWith("Lake Hall-")));
        measure("availability-one", () -> calendar.check(rose, one));
        measure("availability-four", () -> calendar.check(rose, all));
        measure("overview", () -> reports.runReport(rose, from, to, true));
        measure("report", () -> reports.runReport(rose, from, to, false));
    }
}
