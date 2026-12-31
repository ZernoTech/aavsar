package com.zernotech.aavsar;

import java.net.*;
import java.net.http.*;
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties={"ZERNO_MAIL_MODE=preview","server.address=127.0.0.1"})
@EnabledIfEnvironmentVariable(named="AAVSAR_TEST_FIXTURES", matches="true")
class AuthenticationFlowTests {
    @TempDir static Path mailbox;
    @Value("${local.server.port}") int port;
    private JdbcTemplate fixture;
    private final JsonMapper json = new JsonMapper();
    private final String email = UUID.randomUUID() + "@example.test";
    private final String password = UUID.randomUUID().toString();

    @DynamicPropertySource
    static void preview(DynamicPropertyRegistry properties) {
        properties.add("LOCALAPPDATA", () -> mailbox.toString());
    }

    @BeforeEach void requireTemporaryCluster() throws Exception {
        int pg = Integer.parseInt(System.getenv("PGPORT"));
        assertTrue(pg > 1024 && pg != 5432);
        String url = "jdbc:postgresql://127.0.0.1:" + pg + "/aavsar_db";
        assertTrue(url.equals(System.getenv("DB_URL")));
        fixture = new JdbcTemplate(new DriverManagerDataSource(url, "postgres", System.getenv("PGPASSWORD")));
        Path data = Path.of(fixture.queryForObject("""
            select current_setting('data_directory') from pg_roles where rolname='aavsar_test_reader'
            """, String.class)).toRealPath();
        assertEquals(Path.of("target").toRealPath(), data.getParent().getParent());
        assertTrue(data.getParent().getFileName().toString().matches("qa-[a-f0-9]{32}"));
        assertEquals("data", data.getFileName().toString());
    }

    private final class Browser implements AutoCloseable {
        final CookieManager cookies = new CookieManager();
        final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();
        final URI base = URI.create("http://127.0.0.1:" + port + "/api/auth/");

        HttpCookie cookie() {
            return (HttpCookie) cookies.getCookieStore().get(base).stream()
                .filter(c -> c.getName().equals("JSESSIONID")).findFirst().orElseThrow().clone();
        }
        void resume(HttpCookie cookie) { cookies.getCookieStore().add(base, cookie); }
        HttpResponse<String> send(HttpRequest request, int expected) throws Exception {
            var reply = http.send(request, HttpResponse.BodyHandlers.ofString());
            assertEquals(expected, reply.statusCode(), request.uri().getPath());
            return reply;
        }
        JsonNode get(String path, int status) throws Exception {
            var reply = send(HttpRequest.newBuilder(base.resolve(path)).timeout(Duration.ofSeconds(15)).build(), status);
            return status == 200 ? json.readTree(reply.body()) : null;
        }
        String csrf() throws Exception { return get("csrf", 200).get("token").asString(); }
        HttpRequest form(String path, String payload, String token) {
            var request = HttpRequest.newBuilder(base.resolve(path)).timeout(Duration.ofSeconds(15))
                .header("Content-Type", path.equals("login") ? "application/x-www-form-urlencoded" : "application/json");
            if (token != null) request.header("X-CSRF-TOKEN", token);
            return request.POST(HttpRequest.BodyPublishers.ofString(payload)).build();
        }
        HttpResponse<String> post(String path, String payload, int status) throws Exception {
            return send(form(path, payload, csrf()), status);
        }
        void login(String pass, int status) throws Exception { post("login", credentials(pass), status); }
        @Override public void close() { http.close(); }
    }

    private String credentials(String pass) { return "username=" + email + "&password=" + pass; }
    private String body(Object payload) { return json.writeValueAsString(payload); }

    private boolean invite(String code, boolean resend) {
        return fixture.queryForObject("""
            select public.platform_invite(?, 'Identity test hall', ?, sha256(convert_to(?, 'UTF8')), 'preview')
            """, Boolean.class, email, resend, code);
    }

    private String activation(String code) { return body(Map.of("code", code, "password", password)); }

    private void activate(Browser device) throws Exception {
        String invitation = UUID.randomUUID().toString();
        assertTrue(invite(invitation, false));
        device.post("activate", activation(invitation), 201);
    }

    @Test void invitationExpiresAndOnlyTheLatestCanBeUsedOnce() throws Exception {
        try (var browser = new Browser()) {
            String expired = UUID.randomUUID().toString();
            String old = UUID.randomUUID().toString();
            String fresh = UUID.randomUUID().toString();
            assertTrue(invite(expired, false));
            assertTrue(fixture.queryForObject("""
                select expires_at-issued_at=interval '24 hours' from public.owner_requests where email=?
                """, Boolean.class, email));
            assertFalse(invite(old, true));
            assertEquals(1, fixture.update("""
                update public.owner_requests set issued_at=now()-interval '25 hours',
                    expires_at=now()-interval '1 hour' where email=?
                """, email));
            browser.post("activate", activation(expired), 400);
            assertTrue(invite(old, true));
            assertEquals(1, fixture.update("""
                update public.owner_requests set issued_at=now()-interval '61 seconds' where email=?
                """, email));
            assertTrue(invite(fresh, true));
            browser.post("activate", activation(old), 400);
            browser.post("activate", activation(fresh), 201);
            browser.post("activate", activation(fresh), 400);
            assertFalse(invite(UUID.randomUUID().toString(), true));
            browser.login(password, 204);
        }
    }

    private enum Purpose {
        SIGNUP("register", "verify", "Verify your Aavsar email", 200, 201, 400, "website_codes"),
        LOGIN("send-login-code", "login-code", "Your Aavsar sign-in code", 202, 204, 401, "owner_login_codes"),
        RESET("forgot", "reset", "Reset your Aavsar owner password", 202, 204, 400, "owner_resets");

        final String issue, consume, subject, table, where;
        final int sent, accepted, rejected;
        Purpose(String issue, String consume, String subject, int sent, int accepted, int rejected, String table) {
            this.issue = issue;
            this.consume = consume;
            this.subject = subject;
            this.sent = sent;
            this.accepted = accepted;
            this.rejected = rejected;
            this.table = "public." + table;
            where = table.equals("website_codes") ? " where email=?" :
                " where account=(select account_id from public.owner_login(?))";
        }
    }

    private JsonNode issue(Browser device, Purpose purpose, String address) throws Exception {
        var data = purpose == Purpose.SIGNUP ? Map.of("email", address, "business", "Identity test hall")
                : Map.of("email", address);
        var result = json.readTree(device.post(purpose.issue, body(data), purpose.sent).body());
        assertTrue(result.path("preview").asBoolean());
        assertEquals(purpose == Purpose.LOGIN ? Set.of("preview") : Set.of("preview","challenge"),
                Set.copyOf(result.propertyNames()));
        if (purpose != Purpose.LOGIN) assertEquals(4, UUID.fromString(result.get("challenge").asString()).version());
        return result;
    }

    private Map<String,String> proof(Browser device, Purpose purpose, String next) throws Exception {
        var sent = issue(device, purpose, email);
        String code = OwnerFlowTests.readCode(mailbox, email, purpose.subject);
        var fields = new HashMap<>(Map.of("email", email, "code", code));
        if (purpose != Purpose.LOGIN) {
            fields.put("challenge", sent.get("challenge").asString());
            fields.put("password", next);
        }
        if (purpose == Purpose.RESET) fields.put("confirm", next);
        return fields;
    }

    private void age(Purpose purpose, int seconds) {
        assertEquals(1, fixture.update("update " + purpose.table +
            " set issued=now()-make_interval(secs=>?)" + purpose.where, seconds, email));
    }

    @Test void knownAndUnknownAddressesHaveTheSamePublicResponseShape() throws Exception {
        try (var browser = new Browser()) {
            activate(browser);
            for (Purpose purpose : Purpose.values()) {
                issue(browser, purpose, email);
                issue(browser, purpose, UUID.randomUUID() + "@example.test");
            }
        }
    }

    @Test void proofsStayBoundToTheAccountAndChallenge() throws Exception {
        try (var browser = new Browser()) {
            activate(browser);
            String applicant = UUID.randomUUID() + "@example.test";
            var signup = issue(browser, Purpose.SIGNUP, applicant);
            String signupCode = OwnerFlowTests.readCode(mailbox, applicant, Purpose.SIGNUP.subject);
            var reset = proof(browser, Purpose.RESET, UUID.randomUUID().toString());
            var mixed = new HashMap<>(reset);
            mixed.put("email", applicant);
            browser.post("reset", body(mixed), 400);
            mixed.put("email", email);
            mixed.put("challenge", signup.get("challenge").asString());
            browser.post("reset", body(mixed), 400);
            mixed.put("code", signupCode);
            browser.post("reset", body(mixed), 400);
            browser.get("me", 401);
            browser.post("reset", body(reset), 204);
            browser.post("verify", body(Map.of("email", applicant, "challenge", signup.get("challenge").asString(),
                    "password", password, "code", signupCode)), 201);
            browser.login(reset.get("password"), 204);
            assertTrue(email.equals(browser.get("me", 200).get("email").asString()));
        }
    }

    @ParameterizedTest @EnumSource(Purpose.class)
    void expiryCooldownAndReplacement(Purpose purpose) throws Exception {
        try (var browser = new Browser(); var replacement = new Browser()) {
            if (purpose != Purpose.SIGNUP) activate(browser);
            String next = UUID.randomUUID().toString();
            var expired = proof(browser, purpose, next);
            age(purpose, 301);
            browser.post(purpose.consume, body(expired), purpose.rejected);

            var current = proof(browser, purpose, next);
            String when = "select issued from " + purpose.table + purpose.where;
            var issued = fixture.queryForObject(when, java.sql.Timestamp.class, email);
            issue(browser, purpose, email);
            assertEquals(issued, fixture.queryForObject(when, java.sql.Timestamp.class, email));
            age(purpose, 61);
            var fresh = proof(replacement, purpose, next);
            browser.post(purpose.consume, body(current), purpose.rejected);
            replacement.post(purpose.consume, body(fresh), purpose.accepted);
            if (purpose == Purpose.LOGIN) replacement.post("logout", "", 204);
            replacement.post(purpose.consume, body(fresh), purpose.rejected);
        }
    }

    @ParameterizedTest @EnumSource(Purpose.class)
    void fifthFailureConsumesTheAttemptBudget(Purpose purpose) throws Exception {
        try (var browser = new Browser()) {
            if (purpose != Purpose.SIGNUP) activate(browser);
            var good = proof(browser, purpose, UUID.randomUUID().toString());
            var wrong = new HashMap<>(good);
            wrong.put("code", good.get("code").equals("000000") ? "000001" : "000000");
            for (int attempt = 1; attempt <= 5; attempt++) {
                browser.post(purpose.consume, body(wrong), purpose.rejected);
                assertEquals(attempt, fixture.queryForObject("select attempts from " + purpose.table +
                    purpose.where, Integer.class, email));
            }
            browser.post(purpose.consume, body(good), purpose.rejected);
            browser.get("me", 401);
            browser.login(password, purpose == Purpose.SIGNUP ? 401 : 204);
        }
    }

    // Both requests carry a valid CSRF token. Login must share the original
    // anonymous session because its challenge is bound to the requesting browser.
    private boolean firstWins(Purpose purpose, Browser first, Browser second,
                              Map<String,String> one, Map<String,String> two) throws Exception {
        String token = first.csrf();
        if (purpose == Purpose.LOGIN) second.resume(first.cookie());
        var a = first.form(purpose.consume, body(one), token);
        var b = second.form(purpose.consume, body(two), purpose == Purpose.LOGIN ? token : second.csrf());
        var left = first.http.sendAsync(a, HttpResponse.BodyHandlers.discarding());
        var right = second.http.sendAsync(b, HttpResponse.BodyHandlers.discarding());
        int x = left.get(20, TimeUnit.SECONDS).statusCode();
        int y = right.get(20, TimeUnit.SECONDS).statusCode();
        assertTrue((x == purpose.accepted) != (y == purpose.accepted), "Expected one success, got " + x + "/" + y);
        int denied = x == purpose.accepted ? y : x;
        // When login already rotated the session, CSRF can reject the late request first.
        if (purpose != Purpose.LOGIN || denied != 403) assertEquals(purpose.rejected, denied);
        return x == purpose.accepted;
    }

    @Test void simultaneousVerificationCreatesOneAccount() throws Exception {
        try (var first = new Browser(); var second = new Browser()) {
            var one = proof(first, Purpose.SIGNUP, password);
            var two = new HashMap<>(one);
            two.put("password", UUID.randomUUID().toString());
            boolean won = firstWins(Purpose.SIGNUP, first, second, one, two);
            assertEquals(1, fixture.queryForObject(
                "select count(*) from public.owner_login(?)", Integer.class, email));
            first.login((won ? two : one).get("password"), 401);
            first.login((won ? one : two).get("password"), 204);
        }
    }

    @Test void simultaneousLoginCreatesOneAuthenticatedSession() throws Exception {
        try (var first = new Browser(); var second = new Browser(); var original = new Browser()) {
            activate(first);
            var code = proof(first, Purpose.LOGIN, password);
            HttpCookie anonymous = first.cookie();
            original.resume(anonymous);
            boolean won = firstWins(Purpose.LOGIN, first, second, code, code);
            var active = won ? first : second;
            assertRotated(anonymous, active.cookie());
            original.get("me", 401);
            (won ? second : first).get("me", 401);
            assertTrue(email.equals(active.get("me", 200).get("email").asString()));
            assertEquals(1, active.get("sessions", 200).get("devices").size());
        }
    }

    @Test void concurrentResetRevokesBothDevicesAndPendingLogin() throws Exception {
        try (var first = new Browser(); var second = new Browser(); var pending = new Browser();
             var laptop = new Browser(); var phone = new Browser()) {
            activate(first);
            laptop.login(password, 204);
            phone.login(password, 204);
            assertEquals(2, phone.get("sessions", 200).get("devices").size());
            var login = proof(pending, Purpose.LOGIN, password);
            var one = proof(first, Purpose.RESET, UUID.randomUUID().toString());
            var two = new HashMap<>(one);
            two.put("password", UUID.randomUUID().toString());
            two.put("confirm", two.get("password"));
            boolean won = firstWins(Purpose.RESET, first, second, one, two);
            laptop.get("me", 401);
            phone.get("sessions", 401);
            pending.post("login-code", body(login), 401);
            first.login(password, 401);
            first.login((won ? two : one).get("password"), 401);
            first.login((won ? one : two).get("password"), 204);
            assertEquals(1, first.get("sessions", 200).get("devices").size());
            assertEquals(1, fixture.queryForObject("""
                select count(*) from public.owner_auth_history where event='PASSWORD_RESET'
                and user_id=(select account_id from public.owner_login(?))
                """, Integer.class, email));
        }
    }

    private static void assertRotated(HttpCookie before, HttpCookie after) {
        assertFalse(before.getValue().equals(after.getValue()), "Session ID must rotate");
    }

    @Test @ExtendWith(OutputCaptureExtension.class)
    void passwordLoginRotatesSessionAndCsrfLogoutRevokesCookie(CapturedOutput output) throws Exception {
        try (var browser = new Browser(); var previous = new Browser(); var copy = new Browser();
             var other = new Browser()) {
            activate(browser);
            String token = browser.csrf();
            HttpCookie anonymous = browser.cookie();
            previous.resume(anonymous);
            browser.send(browser.form("login", credentials(password), null), 403);
            browser.send(browser.form("login", credentials(password), other.csrf()), 403);
            browser.get("me", 401);
            browser.send(browser.form("login", credentials(password), token), 204);
            HttpCookie session = browser.cookie();
            assertRotated(anonymous, session);
            previous.get("me", 401);
            copy.resume(session);
            copy.get("me", 200);
            browser.send(browser.form("logout", "", null), 403);
            browser.send(browser.form("logout", "", token), 403);
            browser.get("me", 200);
            browser.post("logout", "", 204);
            copy.get("me", 401);
            browser.get("me", 401);
            for (String secret : List.of(password, token, anonymous.getValue(), session.getValue())) {
                assertFalse(output.getAll().contains(secret), "Authentication material in captured logs");
            }
        }
    }

    @Test void closureRevokesPendingProofsAndBothKindsOfSession() throws Exception {
        String directory = "/api/bookings/staff";
        try (var owner = new Browser(); var employee = new Browser();
             var pending = new Browser(); var reset = new Browser()) {
            activate(owner);
            owner.login(password, 204);
            UUID venue = UUID.fromString(owner.get("me", 200).get("id").asString());
            for (String name : List.of("First", "Second")) {
                owner.post(directory, body(Map.of("name",name,"job","Setup","phone","")), 200);
            }
            var staff = owner.get("/api/bookings", 200).get("staff");
            assertEquals(2, staff.size());
            var invitations = new ArrayList<JsonNode>();
            for (var member : staff) {
                String url = directory + "/" + member.get("id").asString() + "/access?action=invite";
                invitations.add(json.readTree(owner.post(url, "{}", 200).body()));
            }
            String staffPassword = UUID.randomUUID().toString();
            String staffLogin = "username=" + invitations.get(0).get("login_id").asString() + "&password=" + staffPassword;
            employee.post("activate-staff", body(Map.of(
                "code",invitations.get(0).get("code").asString(),"password",staffPassword)), 201);
            employee.post("login", staffLogin, 204);
            employee.get("me", 200);
            String loginProof = body(proof(pending, Purpose.LOGIN, password));
            String resetProof = body(proof(reset, Purpose.RESET, UUID.randomUUID().toString()));
            String restriction = java.nio.file.Files.readString(Path.of("scripts/privacy/restrict-closed-venue.sql"));
            var tx = new org.springframework.transaction.support.TransactionTemplate(
                new org.springframework.jdbc.datasource.DataSourceTransactionManager(fixture.getDataSource()));
            var before = TenantState.capture(fixture,venue);
            var refusal = assertThrows(org.springframework.dao.DataAccessException.class, () ->
                tx.executeWithoutResult(status -> {
                    fixture.queryForObject("select set_config('aavsar.closed_venue',?,true)",String.class,UUID.randomUUID().toString());
                    fixture.execute(restriction);
                }));
            assertTrue(refusal.getMostSpecificCause().getMessage().contains("Unknown venue for closure"));
            tx.executeWithoutResult(status -> {
                fixture.queryForObject("select set_config('aavsar.closed_venue',?,true)",String.class,venue.toString());
                fixture.execute(restriction);
                assertFalse(fixture.queryForObject("select active from tenants where id=?", Boolean.class,venue));
                status.setRollbackOnly();
            });
            before.assertUnchanged(fixture);
            employee.get("me", 200);
            owner.get("me", 200);
            tx.executeWithoutResult(status -> {
                fixture.queryForObject("select set_config('aavsar.closed_venue',?,true)",String.class,venue.toString());
                fixture.execute(restriction);
            });
            owner.get("me", 401);
            employee.get("me", 403);
            employee.post("login", staffLogin, 401);
            owner.login(password, 401);
            pending.post("login-code", loginProof, 401);
            reset.post("reset", resetProof, 400);
            pending.post("activate-staff", body(Map.of(
                "code",invitations.get(1).get("code").asString(),"password",staffPassword)), 400);
            assertFalse(fixture.queryForObject("select active from tenants where id=?", Boolean.class,venue));
        }
    }
}
