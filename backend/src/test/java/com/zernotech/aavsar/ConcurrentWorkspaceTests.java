package com.zernotech.aavsar;

import com.zaxxer.hikari.HikariDataSource;
import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.crypto.password.PasswordEncoder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.*;

/** Opt-in, loopback-only HTTP workload on test-local.ps1's disposable PostgreSQL cluster. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"server.address=127.0.0.1", "ZERNO_MAIL_MODE=preview"})
@EnabledIfEnvironmentVariable(named = "AAVSAR_CONCURRENT_FIXTURES", matches = "true")
class ConcurrentWorkspaceTests {
    @Value("${local.server.port}") int port;
    @Autowired PasswordEncoder passwords;
    @Autowired HikariDataSource database;
    private final JsonMapper json = new JsonMapper();
    private static final String REPORT = "/bookings/reports?from=2026-04-01&to=2026-04-30";
    private static final String CALENDAR = "/calendar?start=2026-04-01T00:00&end=2026-05-01T00:00";
    private enum Action { VENUES, CALENDAR_MONTH, CHECK, SUMMARY, REPORT_MONTH }
    private record Sample(Action action, long nanos) {}

    private final class Owner implements AutoCloseable {
        final HttpClient client = HttpClient.newBuilder().cookieHandler(new CookieManager())
                .connectTimeout(Duration.ofSeconds(5)).build();
        final int index;
        final String business;
        final UUID hall;
        String csrf;

        Owner(int index, UUID hall) {
            this.index = index;
            business = index % 2 == 0 ? "Rose Hall" : "Lake Hall";
            this.hall = hall;
        }

        HttpResponse<String> request(String path, String body) throws Exception {
            var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api" + path))
                    .timeout(Duration.ofSeconds(30));
            if (body != null) {
                request.header("X-CSRF-TOKEN", csrf)
                        .header("Content-Type", path.equals("/auth/login")
                                ? "application/x-www-form-urlencoded" : "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(body));
            }
            return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
        }

        String token() throws Exception {
            var response = request("/auth/csrf", null);
            assertEquals(200, response.statusCode());
            return json.readTree(response.body()).get("token").asString();
        }

        void login(String password) throws Exception {
            csrf = token();
            assertEquals(204, request("/auth/login",
                    "username=load" + index + "@example.test&password=" + password).statusCode());
            csrf = token();
        }

        String slot(String start, String end) {
            return json.writeValueAsString(Map.of("start", start, "end", end, "spaces", List.of(hall)));
        }

        Sample read(Action action) throws Exception {
            String path = switch (action) {
                case VENUES -> "/venues";
                case CALENDAR_MONTH -> CALENDAR;
                case CHECK -> "/calendar/check";
                case SUMMARY -> REPORT + "&summary=true";
                case REPORT_MONTH -> REPORT;
            };
            String body = action == Action.CHECK ? slot("2026-04-01T00:00", "2026-05-01T00:00") : null;
            long start = System.nanoTime();
            var response = request(path, body);
            long elapsed = System.nanoTime() - start;
            assertEquals(200, response.statusCode(), path);
            var data = json.readTree(response.body());
            switch (action) {
                case VENUES -> {
                    assertEquals(1, data.get("venues").size());
                    assertEquals(business, data.get("venues").get(0).get("name").asString());
                    assertEquals(100, data.get("halls").size());
                }
                case CHECK, CALENDAR_MONTH -> {
                    assertEquals(action == Action.CHECK ? 30 : 120, data.size());
                    for (var row : data) {
                        assertEquals(business, row.get("customer").asString());
                        if (action == Action.CHECK) assertEquals(hall.toString(), row.get("hall_id").asString());
                    }
                }
                case SUMMARY, REPORT_MONTH -> verifyReport(data, action);
            }
            return new Sample(action, elapsed);
        }

        void verifyReport(JsonNode data, Action action) {
            int expected = index % 2 == 0 ? 120000 : 240000;
            var month = data.get("trend").get(0);
            for (String key : List.of("sales", "collected", "previous_sales", "previous"))
                assertEquals(expected, month.get(key).asDouble(), key);
            if (action == Action.SUMMARY) {
                assertEquals(120, data.get("bookings").asInt());
                return;
            }
            assertEquals(120, data.get("events").size());
            for (var row : data.get("events"))
                assertTrue(row.get("event_name").asString().startsWith(business + "-"));
            var totals = data.get("totals").get(0);
            assertEquals(expected, totals.get("agreed").asDouble());
            assertEquals(expected, totals.get("collected").asDouble());
            assertEquals(0, totals.get("balance").asDouble());
            assertEquals(120, data.get("costs").size());
            var statement = data.get("operating").get("statements").get(0);
            assertEquals(expected, statement.get("sales").asDouble());
            assertEquals(36000, statement.get("direct").asDouble());
            assertEquals(expected - 36000, statement.get("profit").asDouble());
            for (var cost : data.get("costs"))
                assertTrue(cost.get("spaces").asString().startsWith(business + " / Room "));
        }

        public void close() { client.close(); }
    }

    @FunctionalInterface
    private interface Work<T> { T run(Owner user) throws Exception; }

    private <T> List<T> together(List<Owner> users, Work<T> work) throws Exception {
        var start = new CyclicBarrier(users.size());
        try (var pool = Executors.newFixedThreadPool(users.size())) {
            var jobs = users.stream().map(user -> (Callable<T>) () -> {
                start.await(10, TimeUnit.SECONDS);
                return work.run(user);
            }).toList();
            var results = new ArrayList<T>();
            for (var future : pool.invokeAll(jobs, 4, TimeUnit.MINUTES)) results.add(future.get());
            return results;
        }
    }

    // Sample the actual application pool. The fixture connection is outside it.
    private final class PoolSamples implements Runnable {
        int total, queued, peakActive, peakWaiting;

        public void run() {
            var pool = database.getHikariPoolMXBean();
            int waiting = pool.getThreadsAwaitingConnection();
            peakActive = Math.max(peakActive, pool.getActiveConnections());
            peakWaiting = Math.max(peakWaiting, waiting);
            if (waiting > 0) queued++;
            total++;
        }
    }

    private void measure(List<Owner> users) throws Exception {
        var samples = new PoolSamples();
        try (var sampler = Executors.newSingleThreadScheduledExecutor()) {
            sampler.scheduleWithFixedDelay(samples, 0, 50, TimeUnit.MILLISECONDS);
            readWorkload(users);
        }
        assertTrue(samples.total > 0);
        System.out.printf("LOAD pool peakActive=%d/%d peakWaiting=%d queuedSamples=%d/%d%n",
                samples.peakActive, database.getMaximumPoolSize(), samples.peakWaiting, samples.queued, samples.total);
    }

    private void readWorkload(List<Owner> users) throws Exception {
        var mix = Action.values();
        long start = System.nanoTime();
        var rounds = together(users, user -> {
            var samples = new ArrayList<Sample>();
            for (int i = 0; i < 10 * mix.length; i++)
                samples.add(user.read(mix[(i + user.index) % mix.length]));
            return samples;
        });
        double seconds = (System.nanoTime() - start) / 1e9;
        var all = rounds.stream().flatMap(List::stream).toList();
        assertEquals(users.size() * 10 * mix.length, all.size());
        System.out.printf(Locale.ROOT, "LOAD users=%d requests=%d seconds=%.2f req/s=%.2f%n",
                users.size(), all.size(), seconds, all.size() / seconds);
        for (var action : mix) {
            long[] ns = all.stream().filter(s -> s.action == action).mapToLong(Sample::nanos).sorted().toArray();
            System.out.printf(Locale.ROOT, "LOAD %s n=%d median=%.1fms p95=%.1fms max=%.1fms%n",
                    action, ns.length, (ns[ns.length / 2 - 1] + ns[ns.length / 2]) / 2e6,
                    ns[(int) Math.ceil(ns.length * .95) - 1] / 1e6, ns[ns.length - 1] / 1e6);
        }
    }

    private void race(List<Owner> users, JdbcTemplate fixtures, LocalDate day) throws Exception {
        var leads = new HashMap<String, UUID>();
        fixtures.query("select event_name,id from enquiries where start_date=?", rs -> {
            leads.put(rs.getString(1), rs.getObject(2, UUID.class));
        }, day);
        assertTrue(leads.size() >= users.size());
        var end = day.plusDays(2);
        var outcomes = together(users, user -> user.request("/calendar/confirm/" +
                leads.get("load" + user.index + "@example.test"),
                user.slot(day + "T00:00", end + "T00:00")).statusCode());
        for (int group = 0; group < 2; group++) {
            var codes = new ArrayList<Integer>();
            for (int i = group; i < users.size(); i += 2) codes.add(outcomes.get(i));
            assertEquals(1, codes.stream().filter(status -> status == 201).count(), codes::toString);
            assertEquals(codes.size() - 1, codes.stream().filter(status -> status == 409).count(), codes::toString);
            var user = users.get(group);
            assertEquals(1, fixtures.queryForObject("""
                select count(*) from bookings b join booking_spaces s on s.booking_id=b.id
                join booking_history h on h.booking_id=b.id and h.stage='Confirmed'
                where s.hall_id=? and b.starts=? and b.ends=?
                """, Integer.class, user.hall, day, end));
            System.out.printf("LOAD race users=%d %s confirmed=1 conflicts=%d%n", users.size(), user.business, codes.size()-1);
        }
        assertEquals(2, fixtures.queryForObject("select count(*) from bookings where stage='Confirmed' and starts=?", Integer.class, day));
        // Check the second day, exact midnight release and the other business's room concurrently.
        together(users, user -> {
            var own = user.request("/calendar/check", user.slot(day.plusDays(1)+"T09:00", day.plusDays(1)+"T10:00"));
            assertEquals(200, own.statusCode());
            var conflicts = json.readTree(own.body());
            assertEquals(1, conflicts.size());
            assertEquals(user.business, conflicts.get(0).get("customer").asString());
            var next = user.request("/calendar/check", user.slot(end+"T00:00", end+"T01:00"));
            assertEquals(200, next.statusCode());
            assertEquals("[]", next.body());
            var other = users.get(1 - user.index % 2);
            var foreign = user.request("/calendar/check", other.slot(day.plusDays(1)+"T09:00", day.plusDays(1)+"T10:00"));
            assertEquals(404, foreign.statusCode());
            return null;
        });
        System.out.println("LOAD all sessions verified second-day conflict, midnight release and tenant isolation");
    }

    // Two independent sessions in each tenant, opposite hall order, fresh leads
    // each round. Verify committed state as well as the HTTP responses.
    private void multiSpaceRace(List<Owner> users, JdbcTemplate fixtures, LocalDate day) throws Exception {
        var leads = new HashMap<String, UUID>();
        fixtures.query("select event_name,id from enquiries where start_date=?", rs -> {
            leads.put(rs.getString(1), rs.getObject(2, UUID.class));
        }, day);
        var second = fixtures.queryForList("select id from halls where name='Room 2' order by tenant_id", UUID.class);
        var codes = together(users, user -> {
            UUID other = second.get(user.index % 2);
            var spaces = user.index < 2 ? List.of(user.hall, other) : List.of(other, user.hall);
            var body = json.writeValueAsString(Map.of("start", day + "T10:00",
                    "end", day.plusDays(1) + "T12:00", "spaces", spaces));
            return user.request("/calendar/confirm/" + leads.get("load" + user.index + "@example.test"), body)
                .statusCode();
        });
        for (int i = 0; i < 2; i++) {
            assertEquals(List.of(201,409), java.util.stream.Stream.of(codes.get(i), codes.get(i + 2)).sorted().toList());
            var halls = fixtures.queryForList("""
                select s.hall_id from bookings b join booking_spaces s on s.booking_id=b.id
                where b.starts=? and b.tenant_id=(select tenant_id from halls where id=?)
                """, UUID.class, day.atTime(10,0), users.get(i).hall);
            assertEquals(2, halls.size());
            assertEquals(java.util.Set.of(users.get(i).hall, second.get(i)), java.util.Set.copyOf(halls));
        }
        assertEquals(2, fixtures.queryForObject("select count(*) from bookings where starts=?",
                Integer.class, day.atTime(10,0)));
        assertEquals(2, fixtures.queryForObject("""
            select count(*) from booking_history h join bookings b on b.id=h.booking_id where b.starts=?
            """, Integer.class, day.atTime(10,0)));
    }

    @Test
    void concurrentOwnerJourneys() throws Exception {
        var fixtures = new JdbcTemplate(new DriverManagerDataSource(System.getenv("DB_URL"),
                System.getenv("PGUSER"), System.getenv("PGPASSWORD")));
        var password = "Run9!" + UUID.randomUUID().toString().substring(0, 8);
        int count = Integer.parseInt(System.getenv("AAVSAR_LOAD_USERS"));
        assertEquals(count, fixtures.update("""
            insert into owner_credentials(user_id,tenant_id,password_hash)
            select u.id,m.tenant_id,? from app_users u join tenant_memberships m on m.user_id=u.id
            where u.email like 'load%@example.test' and exists(select from pg_roles where rolname='aavsar_test_reader')
            """, passwords.encode(password)));
        var users = new ArrayList<Owner>();
        try {
            var halls = fixtures.queryForList("select id from halls where name='Room 1' order by tenant_id", UUID.class);
            for (int i = 0; i < count; i++) {
                var user = new Owner(i, halls.get(i % 2));
                users.add(user);
                user.login(password);
            }
            for (var action : Action.values()) users.getFirst().read(action);
            for (int offset = 0; offset <= 9; offset += 3) {
                multiSpaceRace(users.subList(0, 4), fixtures, LocalDate.of(2029,6,12).plusDays(offset));
            }
            System.out.println("LOAD race four two-hall rounds verified one winner per tenant and no partial writes");
            var april = LocalDate.of(2029, 4, 12);
            if (count == 50) {
                measure(users.subList(0, 25));
                race(users.subList(0, 25), fixtures, april);
                measure(users);
                race(users, fixtures, april.plusMonths(1));
            } else {
                for (int n : List.of(2, 6, 12)) measure(users.subList(0, n));
                race(users, fixtures, april);
            }
        } finally {
            users.forEach(Owner::close);
        }
    }
}
