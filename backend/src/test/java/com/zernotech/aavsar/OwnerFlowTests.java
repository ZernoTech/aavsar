package com.zernotech.aavsar;

import java.net.*;
import java.net.http.*;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;
import static com.zernotech.aavsar.AuthorizationMatrix.Grant.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties={"ZERNO_MAIL_MODE=preview", "server.address=127.0.0.1",
        "AAVSAR_METRICS_TOKEN=" + OwnerFlowTests.TEST_SCRAPE_TOKEN})
@EnabledIfEnvironmentVariable(named="AAVSAR_TEST_FIXTURES", matches="true")
class OwnerFlowTests {
    static final String TEST_SCRAPE_TOKEN = "test-only-0123456789-abcdefghij-klmnopqrst";
    @TempDir static Path mailbox;

    @DynamicPropertySource
    static void preview(DynamicPropertyRegistry properties) {
        properties.add("LOCALAPPDATA", () -> mailbox.toString());
    }

    // Read only this test's local previews, including asynchronously delivered messages.
    String readCode(String email, String subject) throws Exception {
        return readCode(mailbox, email, subject);
    }

    static String readCode(Path mailbox, String email, String subject) throws Exception {
        Path dir = mailbox.resolve("ZERNO/Aavsar/MailPreview");
        long deadline = System.nanoTime() + java.time.Duration.ofSeconds(10).toNanos();
        while (System.nanoTime() < deadline) {
            if (Files.isDirectory(dir)) {
                try (var files = Files.list(dir)) {
                    for (Path file : files.toList()) {
                        String message = Files.readString(file);
                        if (!message.startsWith("To: " + email + "\nSubject: " + subject + "\n")) continue;
                        var code = Pattern.compile("(?m)^[0-9]{6}$").matcher(message);
                        if (code.find()) {
                            Files.delete(file);
                            return code.group();
                        }
                    }
                }
            }
            Thread.sleep(50);
        }
        return fail("Missing local preview for " + subject);
    }

    void registerOwner(String email, String password) throws Exception {
        registerOwner(email, password, false);
    }

    void registerOwner(String email, String password, boolean repeatDuringCooldown) throws Exception {
        String registration = json.writeValueAsString(Map.of("email", email, "business", "Garden Hall"));
        var response = json.readTree(call("register", registration, 200).body());
        assertTrue(response.get("preview").asBoolean());
        if (repeatDuringCooldown) call("register", registration, 200);
        String code = readCode(email, "Verify your Aavsar email");
        String proof = json.writeValueAsString(Map.of("email", email, "code", code,
            "challenge", response.get("challenge").asString(), "password", password));
        call("verify", proof, 201);
        call("verify", proof, 400);
    }
    @Value("${local.server.port}") int port;
    @org.springframework.beans.factory.annotation.Autowired
    org.springframework.security.crypto.password.PasswordEncoder passwordEncoder;
    String previousRent;
    String otherStaff,otherRole,otherBooking,foreignExpense;
    private static HttpClient browser() {
        return HttpClient.newBuilder().cookieHandler(new CookieManager()).build();
    }
    HttpClient client = browser();
    JsonMapper json = new JsonMapper();
    @MockitoSpyBean(name="databaseProbe") HealthIndicator databaseProbe;

    @Test
    void everyControllerHasAnAccessRule(
            @org.springframework.beans.factory.annotation.Autowired
            @org.springframework.beans.factory.annotation.Qualifier("requestMappingHandlerMapping")
            org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping mappings) {
        AuthorizationMatrix.checkInventory(mappings, false);
    }

    @Test
    void databaseFailureTakesOnlyReadinessDown() throws Exception {
        org.mockito.Mockito.doReturn(Health.down().withDetail("cause", "private-probe-error").build())
            .doCallRealMethod().when(databaseProbe).health();
        assertEquals(200, MonitoringChecks.get(client, port, "health/liveness", null).statusCode());
        var down = MonitoringChecks.get(client, port, "health/readiness", null);
        assertEquals(503, down.statusCode());
        assertEquals(json.readTree("{\"status\":\"DOWN\"}"), json.readTree(down.body()));
        MonitoringChecks.verifyProbes(client, port);
    }

    @Test
    void ownerProbesAndProtectedMetrics() throws Exception {
        MonitoringChecks.verifyProbes(client, port);
        var health = client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port +
            "/api/health?test=private-marker")).build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, health.statusCode());
        assertEquals("Aavsar", json.readTree(health.body()).get("application").asString());
        var scrape = MonitoringChecks.get(client, port, "prometheus", TEST_SCRAPE_TOKEN);
        assertEquals(200, scrape.statusCode());
        assertTrue(scrape.body().contains("http_server_requests_seconds_bucket"));
        assertTrue(scrape.body().contains("hikaricp_connections_pending"));
        assertTrue(scrape.body().contains("aavsar_database_ready"));
        assertTrue(scrape.body().contains("service=\"owner\""));
        assertFalse(scrape.body().contains("private-marker"));
        assertFalse(scrape.body().contains(TEST_SCRAPE_TOKEN));
        assertEquals(403, MonitoringChecks.get(client, port, "env", TEST_SCRAPE_TOKEN).statusCode());
    }

    @Test
    void ownerSignInLogoLoadsBeforeAuthentication() throws Exception {
        var root = URI.create("http://127.0.0.1:" + port);
        var page = client.send(HttpRequest.newBuilder(root.resolve("/owner.html")).build(),
                HttpResponse.BodyHandlers.ofString());
        assertEquals(200, page.statusCode());
        assertTrue(page.body().contains("src=\"/aavsar-logo.webp\""));
        var logo = client.send(HttpRequest.newBuilder(root.resolve("/aavsar-logo.webp")).build(),
                HttpResponse.BodyHandlers.ofByteArray());
        assertEquals(200, logo.statusCode());
        assertEquals("image/webp", logo.headers().firstValue("Content-Type").orElseThrow());
        assertTrue(logo.body().length > 0);
    }

    HttpResponse<String> call(String path, String body, int status) throws Exception {
        return call(client, path, body, status);
    }

    HttpResponse<String> call(HttpClient browser, String path, String body, int status) throws Exception {
        var req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/auth/" + path));
        if (body != null) {
            var token = json.readTree(call(browser, "csrf", null, 200).body()).get("token").asString();
            req.header("X-CSRF-TOKEN", token).header("Content-Type",
                    path.equals("login") ? "application/x-www-form-urlencoded" : "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body));
        }
        var response = browser.send(req.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(status, response.statusCode(), path);
        if (firstBusiness != null && status == 200 && (path.equals("me") || path.equals("sessions"))) {
            matrix.checkSecondBusiness(response.body(), privateMarker);
        }
        return response;
    }

    String venues(String method, String suffix, String body, int status) throws Exception {
        return api(method, "/venues" + suffix, body, status);
    }

    String api(String method, String suffix, String body, int status) throws Exception {
        return api(client, method, suffix, body, status);
    }

    String api(HttpClient browser, String method, String suffix, String body, int status) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api" + suffix));
        if (body != null) {
            var token = json.readTree(call(browser, "csrf", null, 200).body()).get("token").asString();
            request.header("X-CSRF-TOKEN", token).header("Content-Type", "application/json")
                    .method(method, HttpRequest.BodyPublishers.ofString(body));
        }
        var response = browser.send(request.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(status, response.statusCode(), method + suffix);
        if (collectExamples && status / 100 == 2) matrix.record(method, suffix, body);
        if (firstBusiness != null && status / 100 == 2) matrix.checkSecondBusiness(response.body(), privateMarker);
        return response.body();
    }

    JdbcTemplate admin;
    UUID business;
    private final UUID sharedReceiptKey = UUID.randomUUID();
    private UUID previousReceipt;
    private HttpClient secondDevice;
    private final AuthorizationMatrix matrix = new AuthorizationMatrix();
    private final String privateMarker = "Private-" + UUID.randomUUID();
    private boolean collectExamples;
    private UUID firstBusiness;
    private String previousPackage, previousTask, previousItem, previousSupplier;

    private AuthorizationMatrix.Session session() throws Exception {
        String token = json.readTree(call("csrf", null, 200).body()).get("token").asString();
        return new AuthorizationMatrix.Session(client, port, token);
    }

    private void checkEmployeeMatrix() throws Exception {
        if (firstBusiness == null) return;
        var before = TenantState.capture(admin, business);
        matrix.employee(session());
        before.assertUnchanged(admin);
    }

    private void checkPausedOwner() throws Exception {
        if (firstBusiness == null) return;
        var before = TenantState.capture(admin, business);
        matrix.expect(session(), 403, AuthorizationMatrix.WORKSPACE);
        call("me", null, 200);
        call("sessions", null, 200);
        before.assertUnchanged(admin);
    }

    private void checkInactiveStaff(String staffPath) throws Exception {
        var invitation = json.readTree(api("POST", staffPath + "/access?action=invite", "{}", 200));
        String password = UUID.randomUUID().toString();
        String login = "username=" + invitation.get("login_id").asString() + "&password=" + password;
        try (var device = browser()) {
            call(device, "activate-staff", json.writeValueAsString(Map.of(
                    "code", invitation.get("code").asString(), "password", password)), 201);
            call(device, "login", login, 204);
            call(device, "me", null, 200);
            api("PUT", staffPath + "/active?active=false", "{}", 200);
            call(device, "me", null, 403);
            var before = TenantState.capture(admin, business);
            String csrf = json.readTree(call(device, "csrf", null, 200).body()).get("token").asString();
            matrix.employee(new AuthorizationMatrix.Session(device, port, csrf));
            before.assertUnchanged(admin);
            api("POST", staffPath + "/access?action=invite", "{}", 409);
            call(device, "login", login, 401);
            api("PUT", staffPath + "/active?active=true", "{}", 200);
            call(device, "login", login, 401);
        }
    }

    @Test
    void independentOwnersKeepSeparateWorkspacesAcrossRequests() throws Exception {
        String first = UUID.randomUUID() + "@example.test";
        String second = UUID.randomUUID() + "@example.test";
        registerOwner(first, "LocalGardenBirds9!");
        registerOwner(second, "LocalGardenBirds9!");
        try (var other = browser()) {
            String code = requestLogin(first);
            call("login-code", json.writeValueAsString(Map.of("email", first, "code", code)), 204);
            call(other, "login", "username=" + second + "&password=LocalGardenBirds9!", 204);
            String firstId = json.readTree(call("me", null, 200).body()).get("id").asString();
            String secondId = json.readTree(call(other, "me", null, 200).body()).get("id").asString();
            assertNotEquals(firstId, secondId);

            String north = json.writeValueAsString(Map.of("name", "North", "address", "North Road"));
            String south = json.writeValueAsString(Map.of("name", "South", "address", "South Road"));
            String a = json.readTree(venues("POST", "", north, 201)).get("id").asString();
            String b = json.readTree(api(other, "POST", "/venues", south, 201)).get("id").asString();
            api(other, "PUT", "/venues/" + a, south, 404);
            venues("PUT", "/" + b, north, 404);
            // A renewal belongs to the authenticated business, even with a second owner signed in.
            call("renewal", "{}", 204);
            var pending = json.readTree(call("me", null, 200).body()).get("renewal_requested_at");
            assertTrue(pending != null && !pending.isNull());
            call("renewal", "{}", 204);
            assertEquals(pending, json.readTree(call("me", null, 200).body()).get("renewal_requested_at"));
            assertTrue(json.readTree(call(other, "me", null, 200).body()).get("renewal_requested_at").isNull());
            for (int round = 0; round < 3; round++) {
                var one = json.readTree(venues("GET", "", null, 200)).get("venues");
                var two = json.readTree(api(other, "GET", "/venues", null, 200)).get("venues");
                assertEquals(1, one.size());
                assertEquals(1, two.size());
                assertEquals(a, one.get(0).get("id").asString());
                assertEquals(b, two.get(0).get("id").asString());
                assertEquals("North", one.get(0).get("name").asString());
                assertEquals("South", two.get(0).get("name").asString());
            }
            String restriction = Files.readString(Path.of("scripts/privacy/restrict-closed-venue.sql"));
            var tx = new org.springframework.transaction.support.TransactionTemplate(
                    new org.springframework.jdbc.datasource.DataSourceTransactionManager(admin.getDataSource()));
            tx.executeWithoutResult(status -> {
                admin.queryForObject("select set_config('aavsar.closed_venue',?,true)",String.class,firstId);
                admin.execute(restriction);
                admin.execute(restriction);
            });
            call("me", null, 401);
            call("login", "username=" + first + "&password=LocalGardenBirds9!", 401);
            assertEquals(secondId, json.readTree(call(other, "me", null, 200).body()).get("id").asString());
        }
    }

    private String requestLogin(String email) throws Exception {
        String request = json.writeValueAsString(Map.of("email", email));
        var reply = json.readTree(call("send-login-code", request, 202).body());
        assertTrue(reply.get("preview").asBoolean());
        assertFalse(reply.has("code"));
        return readCode(email, "Your Aavsar sign-in code");
    }

    private String wrongCode(String code) {
        return code.equals("000000") ? "000001" : "000000";
    }

    @Test
    void combinedOtpLimitIncludesUnknownAddressesAndAllPurposes() throws Exception {
        String email = UUID.randomUUID() + "@example.test";
        String body = json.writeValueAsString(Map.of("email", email));
        String signup = json.writeValueAsString(Map.of("email", email, "business", "Test Hall"));
        for (int i = 0; i < 4; i++) {
            call("forgot", body, 202);
            call("send-login-code", body, 202);
        }
        var response = call("register", signup, 429);
        assertTrue(response.headers().firstValueAsLong("Retry-After").orElseThrow() > 0);
        call("forgot", body, 429);
    }

    @Test
    void passwordCooldownSurvivesNewBrowserAndAllowsEmailLogin() throws Exception {
        String email = UUID.randomUUID() + "@example.test";
        registerOwner(email, "LocalGardenBirds9!", true);
        String login = "username=" + email + "&password=";
        for (int i = 0; i < 5; i++) call("login", login + "wrong", 401);
        try (var other = browser()) {
            var blocked = call(other, "login", "username=" + email.toUpperCase(java.util.Locale.ROOT)
                + "&password=LocalGardenBirds9!", 429);
            int seconds = Integer.parseInt(blocked.headers().firstValue("Retry-After").orElseThrow());
            assertTrue(seconds > 0 && seconds <= 900);
            call(other, "me", null, 401);
        }
        String code = requestLogin(email);
        call("login-code", json.writeValueAsString(Map.of("email", email, "code", code)), 204);
        assertEquals(email, json.readTree(call("me", null, 200).body()).get("email").asString());
    }

    @Test
    void staffPasswordFailuresAreLimitedIndependently() throws Exception {
        String staff = "username=S-0123456789ab&password=wrong";
        for (int i = 0; i < 5; i++) call("login", staff, 401);
        call("login", staff, 429);
        call("login", "username=S-0123456789ac&password=wrong", 401);
    }

    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void rejectedPasswordsStayPrivate(CapturedOutput output) throws Exception {
        String rejected = "private-" + UUID.randomUUID().toString().substring(0,5);
        String body = json.writeValueAsString(Map.of("email", "owner@example.test",
            "code", "012345", "challenge", UUID.randomUUID(), "password", rejected));
        var response = call("verify", body, 400);
        assertTrue(response.body().isEmpty());
        assertEquals("rejected", response.headers().firstValue("X-Aavsar-Password-Policy").orElseThrow());
        assertFalse(output.getAll().contains(rejected));
    }

    @Test
    void expiredLoginCodeFailsAndCanBeReplaced() throws Exception {
        String email = UUID.randomUUID() + "@example.test";
        registerOwner(email, "LocalGardenBirds9!");
        String code = requestLogin(email);
        assertEquals(1, admin.update("""
            update owner_login_codes set issued=now()-interval '6 minutes'
            where account=(select account_id from public.owner_login(?))
            """, email));
        call("login-code", json.writeValueAsString(Map.of("email", email, "code", code)), 401);
        call("me", null, 401);
        String replacement = requestLogin(email);
        call("login-code", json.writeValueAsString(Map.of("email", email, "code", replacement)), 204);
    }

    @Test
    void emailLoginRequiresOriginalBrowserAndCorrectCode() throws Exception {
        String email = UUID.randomUUID() + "@example.test";
        registerOwner(email, "LocalGardenBirds9!");
        String code = requestLogin(email);
        String proof = json.writeValueAsString(Map.of("email", email, "code", code));
        try (var other = browser()) {
            call(other, "login-code", proof, 401);
            call(other, "me", null, 401);
        }
        call("login-code", json.writeValueAsString(Map.of("email", email, "code", wrongCode(code))), 401);
        call("me", null, 401);
        call("login-code", proof, 204);
        assertEquals(email, json.readTree(call("me", null, 200).body()).get("email").asString());
        call("logout", "", 204);
        call("login-code", proof, 401);
    }

    @Test
    void fiveWrongAttemptsBlockEvenTheCorrectLoginCode() throws Exception {
        String email = UUID.randomUUID() + "@example.test";
        registerOwner(email, "LocalGardenBirds9!");
        String code = requestLogin(email);
        String wrong = json.writeValueAsString(Map.of("email", email, "code", wrongCode(code)));
        for (int i = 0; i < 5; i++) call("login-code", wrong, 401);
        call("login-code", json.writeValueAsString(Map.of("email", email, "code", code)), 401);
        call("me", null, 401);
    }

    @Test
    void ownerCanReviewAndEndOnlyTheirOwnSessions() throws Exception {
        String email = UUID.randomUUID() + "@example.test";
        String foreign = UUID.randomUUID() + "@example.test";
        registerOwner(email, "LocalGardenBirds9!");
        registerOwner(foreign, "LocalGardenBirds9!");
        String login = "username=" + email + "&password=LocalGardenBirds9!";
        call("sessions", null, 401);
        call("login", login + "wrong", 401);
        call("login", login, 204);
        try (var other = browser(); var outsider = browser()) {
            call(outsider, "login", "username=" + foreign + "&password=LocalGardenBirds9!", 204);
            var codeRequest = json.writeValueAsString(Map.of("email",email));
            call(other, "send-login-code", codeRequest, 202);
            String code = readCode(email, "Your Aavsar sign-in code");
            call(other, "login-code", json.writeValueAsString(Map.of("email",email,"code",wrongCode(code))), 401);
            call(other, "login-code", json.writeValueAsString(Map.of("email",email,"code",code)), 204);
            var record = json.readTree(call("sessions",null,200).body());
            var devices = record.get("devices");
            assertEquals(2,devices.size());
            assertTrue(devices.get(0).get("current").asBoolean());
            assertEquals("EMAIL_OTP",devices.get(1).get("method").asString());
            assertEquals("OTP_FAILED",record.get("history").get(1).get("event").asString());
            assertEquals("PASSWORD_FAILED",record.get("history").get(3).get("event").asString());
            var separate = json.readTree(call(outsider,"sessions",null,200).body());
            assertEquals(1,separate.get("devices").size());
            assertEquals(1,separate.get("history").size());
            String path = "/auth/sessions/" + devices.get(1).get("id").asString();
            api(outsider,"DELETE",path,"{}",404);
            api("DELETE","/auth/sessions/" + devices.get(0).get("id").asString(),"{}",404);
            call(other,"me",null,200);
            api("DELETE",path,"{}",204);
            call(other,"me",null,401);
            call(other,"login",login,204);
            api("DELETE","/auth/sessions/others","{}",204);
            call(other,"me",null,401);
            call(outsider,"me",null,200);
            var after = json.readTree(call("sessions",null,200).body());
            assertEquals(1,after.get("devices").size());
            assertEquals("REMOTE_SIGN_OUT",after.get("history").get(0).get("event").asString());
            call("logout","",204);
            call("login",login,204);
            assertEquals("SIGNED_OUT",json.readTree(call("sessions",null,200).body())
                    .get("history").get(1).get("event").asString());
        }
    }

    @Test
    void resetRejectsReplayAndRevokesSessionsAndPendingCodes() throws Exception {
        String email = UUID.randomUUID() + "@example.test";
        registerOwner(email, "LocalGardenBirds9!");
        // Simulate the previously accepted hash without permitting short passwords for new accounts.
        assertEquals(1,admin.update("""
            update owner_credentials set password_hash=?
            where user_id=(select id from app_users where email=?)
            """,passwordEncoder.encode("Legacy9!"),email));
        String login = "username=" + email + "&password=";
        try (var signedIn = browser()) {
            call(signedIn, "login", login + "Legacy9!", 204);
            call(signedIn, "me", null, 200);
            String pending = requestLogin(email);
            String request = json.writeValueAsString(Map.of("email", email));
            var challenge = json.readTree(call("forgot", request, 202).body()).get("challenge").asString();
            String code = readCode(email, "Reset your Aavsar owner password");
            var fields = new java.util.HashMap<>(Map.of("email", email, "challenge", challenge,
                "password", "UpdatedGardenBirds8!", "confirm", "UpdatedGardenBirds8!", "code", wrongCode(code)));
            call("reset", json.writeValueAsString(fields), 400);
            fields.put("code", code);
            for (String invalid : new String[]{"Legacy9!","password123456789","x".repeat(128)+"z"}) {
                fields.put("password",invalid);
                fields.put("confirm",invalid);
                var refusal = call("reset",json.writeValueAsString(fields),400);
                assertTrue(refusal.headers().firstValue("X-Aavsar-Password-Policy").isPresent());
            }
            fields.put("password","UpdatedGardenBirds8!");
            fields.put("confirm", "DifferentGardenBirds8!");
            call("reset", json.writeValueAsString(fields), 400);
            fields.put("confirm", "UpdatedGardenBirds8!");
            String reset = json.writeValueAsString(fields);
            call("reset", reset, 204);
            call("reset", reset, 400);
            call(signedIn, "me", null, 401);
            call("login-code", json.writeValueAsString(Map.of("email", email, "code", pending)), 401);
            call("login", login + "Legacy9!", 401);
            call("login", login + "UpdatedGardenBirds8!", 204);
            var access = json.readTree(call("sessions",null,200).body());
            assertEquals(1,access.get("devices").size());
            assertTrue(access.get("history").toString().contains("PASSWORD_RESET"));
        }
    }

    @org.junit.jupiter.api.BeforeEach
    void fixtureAdmin() {
        admin = new JdbcTemplate(new DriverManagerDataSource(System.getenv("DB_URL"),
                System.getenv("PGUSER"), System.getenv("PGPASSWORD")));
    }

    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void onboarding(CapturedOutput output) throws Exception {
        TenantState firstState = null;
        call("me", null, 401);
        venues("GET", "", null, 401);
        String previousVenue = null;
        String previousHall = null;
        api("GET","/contacts",null,401);
        String otherCustomer = null;
        String previousQuote = null;
        String previousSlot = null;
        for (String source : new String[]{"SELF", "ADMIN"}) {
            collectExamples = source.equals("SELF");
            if (!collectExamples) {
                matrix.anonymous(session());
                matrix.requireCsrf(client, port, AuthorizationMatrix.Group.PUBLIC, AuthorizationMatrix.Group.ANONYMOUS);
            }
            String email = UUID.randomUUID() + "@example.test";
            String password = "Garden9!" + UUID.randomUUID().toString().substring(0, 8);
            String login = "username=" + email + "&password=" + password;
            call("login", login, 401);
            if (source.equals("SELF")) {
                registerOwner(email, password);
            } else {
                admin.update("insert into owner_requests(email,business,source) values (?, 'Garden Hall','ADMIN')", email);
                String code = UUID.randomUUID().toString();
                String activation = json.writeValueAsString(Map.of("code", code, "password", password));
                assertEquals(1, admin.update("""
                    update owner_requests set code_digest=sha256(convert_to(?, 'UTF8')),
                    expires_at=now()-interval '1 hour' where email=? and source=?
                    """, code, email, source));
                call("activate", activation, 400);
                admin.update("update owner_requests set expires_at=now()+interval '1 hour' where email=?", email);
                call("activate", activation, 201);
                call("activate", activation, 400);
            }
            call("login", login + "wrong", 401);
            call("login", login, 204);
            var me = json.readTree(call("me", null, 200).body());
            assertEquals("OWNER", me.get("role_code").asString());
            assertEquals(email, me.get("email").asString());
            assertTrue(me.get("trial_active").asBoolean());
            business = UUID.fromString(me.get("id").asString());
            assertEquals("Trial", me.get("subscription_status").asString());
            assertTrue(me.get("renewal_requested_at").isNull());
            admin.update("update tenants set paid_until=now()-interval '1 day' where id=?",business);
            checkPausedOwner();
            assertEquals("Expired",json.readTree(call("me",null,200).body()).get("subscription_status").asString());
            venues("GET","",null,403);
            call("renewal","{}",204);
            var requested = json.readTree(call("me",null,200).body()).get("renewal_requested_at");
            assertFalse(requested.isNull());
            call("renewal","{}",204);
            assertEquals(requested,json.readTree(call("me",null,200).body()).get("renewal_requested_at"));
            venues("GET","",null,403);
            admin.update("update tenants set grace_until=now()+interval '1 day' where id=?",business);
            assertEquals("Grace period",json.readTree(call("me",null,200).body()).get("subscription_status").asString());
            venues("GET","",null,200);
            admin.update("update tenants set subscription_hold='Cancelled' where id=?",business);
            checkPausedOwner();
            call("renewal","{}",403);
            venues("GET","",null,403);
            admin.update("update tenants set subscription_hold=null,paid_until=now()+interval '30 days',grace_until=null where id=?",business);
            assertEquals("Active",json.readTree(call("me",null,200).body()).get("subscription_status").asString());
            assertTrue(admin.queryForObject("select trial_ends_at-trial_started_at=interval '720 hours' from tenants where id=?",
                    Boolean.class, UUID.fromString(me.get("id").asString())));
            var beforePlan=admin.queryForObject("select renewal_requested_at from tenants where id=?",java.time.OffsetDateTime.class,business);
            admin.queryForObject("select public.publish_plan('Annual',12,9999,2,2)",Boolean.class);
            var offer=json.readTree(call("me",null,200).body()).get("plans").get(0);
            call("renewal","{\"plan\":\""+UUID.randomUUID()+"\"}",403);
            call("renewal","{\"plan\":\""+offer.get("id").asString()+"\"}",204);
            assertFalse(admin.queryForObject("select public.platform_approve(id,?,proposed_end,'test','stale') from public.platform_directory() where id=?",Boolean.class,beforePlan,business));
            call("renewal","{}",403);
            admin.queryForObject("select public.archive_plan(?::uuid)",Boolean.class,offer.get("id").asString());
            assertEquals(offer,json.readTree(call("me",null,200).body()).get("requested_plan"));
            assertFalse(admin.queryForObject("select public.platform_approve(id,requested,current_date+900,'test','ref') from public.platform_directory() where id=?",Boolean.class,business));
            assertTrue(admin.queryForObject("select public.platform_approve(id,requested,proposed_end,'test','ref') from public.platform_directory() where id=?",Boolean.class,business));
            var account=json.readTree(call("me",null,200).body());
            assertEquals(offer,account.get("current_plan"));
            assertEquals(1,account.get("renewals").size());
            var approval=account.get("renewals").get(0);
            String stamp=java.time.OffsetDateTime.parse(approval.get("at").asString())
                .atZoneSameInstant(java.time.ZoneId.of("Asia/Kolkata"))
                .format(java.time.format.DateTimeFormatter.ofPattern("ddMMyyyy"));
            assertEquals((source.equals("SELF")?"GH":"GH2")+"-"+stamp+"-0001",approval.get("number").asString());
            String location = "{\"name\":\"Rose\",\"address\":\"Lake Road\"}";
            if (firstBusiness != null) {
                var before = TenantState.capture(admin, business);
                matrix.owner(session());
                before.assertUnchanged(admin);
                firstState.assertUnchanged(admin);
            }
            String room = "{\"name\":\"Blue\",\"capacity\":250}";
            assertTrue(json.readTree(venues("GET", "", null, 200)).get("venues").isEmpty());
            if (previousVenue != null) {
                venues("PUT", previousVenue, location, 404);
                venues("POST", previousVenue + "/halls", room, 404);
                venues("PATCH", previousHall, "{\"active\":false}", 404);
            }
            String venue = "/" + json.readTree(venues("POST", "", location, 201)).get("id").asString();
            if (previousHall != null) {
                String mixedHall = venue + previousHall.substring(previousHall.indexOf("/halls/"));
                venues("PUT", mixedHall, room, 404);
                venues("PATCH", mixedHall, "{\"active\":false}", 404);
            }
            venues("POST", "", location, 409);
            venues("PUT", venue, location.replace("Lake","Park"), 204);
            venues("POST", venue + "/halls", room.replace("250","0"), 400);
            String hall = venue + "/halls/" + json.readTree(venues("POST", venue + "/halls", room, 201)).get("id").asString();
            venues("POST", venue + "/halls", room, 409);
            venues("PUT", hall, room.replace("250","400"), 204);
            venues("PATCH", hall, "{\"active\":false}", 204);
            var saved = json.readTree(venues("GET", "", null, 200));
            assertEquals(1, saved.get("halls").size());
            assertFalse(saved.get("halls").get(0).get("active").asBoolean());
            assertEquals(400, saved.get("halls").get(0).get("capacity").asInt());
            assertEquals("BANQUET_HALL", saved.get("halls").get(0).get("space_type").asString());
            String archived = hall.substring(hall.lastIndexOf('/') + 1);
            venues("GET", "/halls/" + archived + "/pricing", null, 404);
            api("POST", "/calendar/check", """
                {"start":"2027-04-12T18:00","end":"2027-04-13T01:00","spaces":["%s"]}
                """.formatted(archived), 404);
            venues("PATCH", hall, "{\"active\":true}", 204);
            String base = hall.substring(hall.indexOf("/halls/"));
            String slot = """
                    {"name":"Evening","starts":"18:00","ends":"01:00","currency":"INR","rate":5000.25,"active":true}
                    """;
            String rental = """
                    {"name":"Gold","inclusions":"Lighting","total":7200.50,"active":true}
                    """;
            if (previousSlot != null) {
                venues("PUT", base + "/slots/" + previousSlot, slot, 404);
                venues("POST", base + "/slots/" + previousSlot + "/packages", rental, 404);
                venues("GET", previousHall.substring(previousHall.indexOf("/halls/")) + "/pricing", null, 404);
            }
            venues("POST", base + "/slots", slot.replace("01:00","18:00"), 400);
            venues("POST", base + "/slots", slot.replace("5000.25","-1"), 400);
            previousSlot = json.readTree(venues("POST", base + "/slots", slot, 201)).get("id").asString();
            venues("POST", base + "/slots", slot, 409);
            String slotPath = base + "/slots/" + previousSlot;
            String packages = slotPath + "/packages";
            if (previousPackage != null) venues("PUT", packages + "/" + previousPackage, rental, 404);
            String pack = json.readTree(venues("POST", packages, rental, 201)).get("id").asString();
            previousPackage = pack;
            venues("POST", packages, rental, 409);
            venues("PUT", packages + "/" + pack, rental.replace("7200.50","8800.75"), 204);
            var pricing = json.readTree(venues("GET", base + "/pricing", null, 200));
            assertEquals("01:00", pricing.get("slots").get(0).get("ends").asString());
            assertEquals(8800.75, pricing.get("packages").get(0).get("total").asDouble());
            venues("PUT", slotPath, slot.replace("true","false"), 204);
            venues("POST", packages, rental, 404);
            venues("PUT", slotPath, slot, 204);
            String lawn = """
                {"name":"Garden","capacity":600,"spaceType":"LAWN","facilities":["PARKING","STAGE"]}
                """;
            venues("PUT", hall, lawn.replace("LAWN","UNKNOWN"), 400);
            venues("PUT", hall, lawn.replace("STAGE","UNKNOWN"), 400);
            venues("PUT", hall, lawn, 204);
            var space = json.readTree(venues("GET", "", null, 200)).get("halls").get(0);
            assertEquals("LAWN", space.get("space_type").asString());
            assertEquals(2, space.get("facilities").size());
            assertEquals(1, json.readTree(venues("GET", base + "/pricing", null, 200)).get("packages").size());
            venues("PUT", hall, lawn.replace("[\"PARKING\",\"STAGE\"]","[]"), 204);
            assertTrue(json.readTree(venues("GET", "", null, 200)).get("halls").get(0).get("facilities").isEmpty());
            String otherSpace = json.readTree(venues("POST", venue + "/halls", lawn.replace("Garden","Second"), 201)).get("id").asString();
            venues("POST",venue+"/halls",lawn.replace("Garden","Third"),422);
            String contact = """
                    {"name":"Sample Owner","phone":"12345 67890","email":""}
                    """;
            assertTrue(json.readTree(api("GET","/contacts",null,200)).get("customers").isEmpty());
            String customer = json.readTree(api("POST","/contacts/customers",contact,201)).get("id").asString();
            api("POST","/contacts/customers",contact.replace("12345 67890","1234567890"),409);
            String customerName = collectExamples ? privateMarker : "Second Customer";
            api("PUT","/contacts/customers/"+customer,contact.replace("Sample Owner",customerName),204);
            assertTrue(api("GET","/contacts",null,200).contains(customerName));
            String spaceId = hall.substring(hall.lastIndexOf('/')+1);
            String enquiry = """
                    {"customerId":"%s","event":"Wedding","guests":300,"start":"2027-04-12","end":"2027-04-13",
                    "status":"New","followUp":"2027-04-01","source":"Walk-in","notes":"Stage","spaces":["%s"]}
                    """.formatted(customer,spaceId);
            api("POST","/contacts/enquiries",enquiry.replace("04-13","04-11"),400);
            if (otherCustomer != null) {
                api("PUT","/contacts/customers/"+otherCustomer,contact,404);
                api("POST","/contacts/enquiries",enquiry.replace(customer,otherCustomer),404);
                api("POST","/contacts/enquiries",enquiry.replace(spaceId,previousHall.substring(previousHall.lastIndexOf('/')+1)),404);
            }
            String lead = json.readTree(api("POST","/contacts/enquiries",enquiry,201)).get("id").asString();
            assertEnquiryRollback(lead, enquiry, spaceId);
            if (previousQuote != null) {
                api("GET",previousQuote,null,404);
                api("GET",previousQuote.replace("/quotes/","/payments/"),null,404);
                api("POST",previousQuote+"/2/accept","{}",404);
                api("POST",previousQuote.replace("/quotes/","/payments/"),
                    payment(UUID.randomUUID().toString(),0,1),404);
                String foreignSpace = previousHall.substring(previousHall.lastIndexOf('/') + 1);
                api("POST", "/calendar/check", """
                    {"start":"2027-04-12T18:00","end":"2027-04-13T01:00","spaces":["%s","%s"]}
                    """.formatted(spaceId, foreignSpace), 404);
            }
            previousQuote = "/quotes/" + lead;
            try (var other = browser()) {
                secondDevice = other;
                call(other, "login", login, 204);
                quote(previousQuote, pack, packages, rental);
                call(other, "logout", "", 204);
            }
            api("PUT","/contacts/enquiries/"+lead,enquiry.replace("New","Closed"),204);
            var savedContacts = json.readTree(api("GET","/contacts",null,200));
            assertEquals(1,savedContacts.get("enquiries").size());
            assertEquals(1,savedContacts.get("spaces").size());
            assertTrue(savedContacts.get("enquiries").get(0).get("follow_up").isNull());
            assertEquals("2027-04-13",savedContacts.get("enquiries").get(0).get("end_date").asString());
            calendar(enquiry,spaceId,otherSpace);
            if (collectExamples) {
                var before = TenantState.capture(admin, business);
                matrix.requireCsrf(client, port, AuthorizationMatrix.WORKSPACE);
                matrix.requireCsrf(client, port, AuthorizationMatrix.Group.OWNER);
                before.assertUnchanged(admin);
            }
            otherCustomer = customer;
            previousVenue = venue;
            previousHall = hall;
            call("logout", "", 204);
            call("me", null, 401);
            if (collectExamples) {
                matrix.requirePositiveExamples();
                firstBusiness = business;
                firstState = TenantState.capture(admin, firstBusiness);
            }
        }
        firstState.assertUnchanged(admin);
        assertFalse(output.getAll().contains(privateMarker), "Customer data in captured application logs");
    }

    private void assertEnquiryRollback(String lead, String enquiry, String space) throws Exception {
        String path = "/contacts/enquiries/" + lead;
        String invalid = enquiry.replace(space, UUID.randomUUID().toString()).replace("Wedding", "Changed");
        api("PUT", path, invalid, 404);
        var contacts = json.readTree(api("GET", "/contacts", null, 200));
        assertEquals("Wedding", contacts.get("enquiries").get(0).get("event_name").asString());
        assertEquals(1, contacts.get("spaces").size());
        assertEquals(space, contacts.get("spaces").get(0).get("hall_id").asString());
    }

    void quote(String path,String pack,String packages,String rental) throws Exception {
        var catalogue=json.readTree(api("GET",path,null,200)).get("catalogue");
        assertEquals(2,catalogue.size());
        String offer = """
            {"previous":0,"currency":"INR","items":[
              {"product":"%s","description":%s,"rate":8800.75,"quantity":2},
              {"description":"Chairs","rate":10.25,"quantity":100}],
              "total":18000,"terms":"Two days","note":"First discussion"}
            """.formatted(pack,catalogue.get(1).get("description"));
        api("POST",path,offer.replace("8800.75","1"),409);
        api("POST",path,offer.replace("INR","USD"),409);
        api("POST",path,offer.replace("18000","-1"),400);
        api("POST",path,offer,201);
        api("GET",path.replace("/quotes/","/payments/"),null,404);
        api("POST",path,offer,409);
        venues("PUT",packages+"/"+pack,rental,204);
        // Refuse a stale catalogue item while allowing price-only negotiation on the saved snapshot.
        api("POST",path,offer.replace("\"previous\":0","\"previous\":1"),409);
        String revised = """
            {"previous":1,"currency":"INR","items":[],"total":17500,"terms":"Two days","note":"Counteroffer"}
            """;
        api("POST",path,revised,201);
        api("POST",path+"/1/accept","{}",409);
        api("POST",path+"/2/accept","{}",204);
        api("POST",path,revised.replace("previous\":1","previous\":2"),409);
        var history=json.readTree(api("GET",path,null,200)).get("history");
        assertEquals(2,history.size());
        assertEquals(18626.50,history.get(0).get("standard_total").asDouble());
        assertEquals(18000,history.get(1).get("offered_total").asInt());
        assertEquals(17500,history.get(0).get("offered_total").asInt());
        assertEquals(history.get(1).get("snapshot"),history.get(0).get("snapshot"));
        assertFalse(history.get(0).get("accepted_at").isNull());
        payments(path.replace("/quotes/","/payments/"),history.get(0).get("id").asString());
    }

    private java.util.List<HttpResponse<String>> submitTogether(String path, String first, String second) throws Exception {
        var sessions = java.util.List.of(client, secondDevice);
        var bodies = java.util.List.of(first, second);
        var requests = new java.util.ArrayList<HttpRequest>();
        for (int i=0; i<2; i++) {
            var csrf = json.readTree(call(sessions.get(i),"csrf",null,200).body()).get("token").asString();
            requests.add(HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api"+path))
                    .header("X-CSRF-TOKEN",csrf).header("Content-Type","application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(bodies.get(i))).build());
        }
        var a = client.sendAsync(requests.get(0), HttpResponse.BodyHandlers.ofString());
        var b = secondDevice.sendAsync(requests.get(1), HttpResponse.BodyHandlers.ofString());
        return java.util.List.of(a.join(), b.join());
    }

    void payments(String path,String quote) throws Exception {
        String key=sharedReceiptKey.toString();
        String advance="""
            {"quoteId":"%s","requestId":"%s","previous":0,"amount":"5000.25",
             "receivedOn":"2025-01-01","method":"UPI","reference":"TEST-1"}
            """.formatted(quote,key);
        api("POST",path,advance.replace("5000.25","0"),400);
        api("POST",path,advance.replace("5000.25","17500.01"),400);
        api("POST",path,advance.replace("2025","2999"),400);
        for (String amount : new String[]{"-1","0.001","100000000000000.00"}) {
            api("POST",path,advance.replace("5000.25",amount),400);
        }
        var same = submitTogether(path,advance,advance);
        assertEquals(java.util.List.of(200,200),same.stream().map(HttpResponse::statusCode).toList());
        String receipt=same.getFirst().body();
        assertEquals(receipt,same.getLast().body());
        UUID id=UUID.fromString(json.readTree(receipt).get("receipt_id").asString());
        assertNotEquals(previousReceipt,id);
        previousReceipt=id;
        assertEquals(java.util.List.of(id),admin.queryForList(
                "select receipt_id from payments where tenant_id=? and request_id=?", UUID.class,business,sharedReceiptKey));
        assertEquals(receipt,api("POST",path,advance,200));
        api("POST",path,advance.replace("5000.25","1"),409);
        String next=advance.replace("previous\":0","previous\":1");
        api("POST",path,next,409);
        api("POST",path,next.replace(key,UUID.randomUUID().toString()),409);
        String token=json.readTree(call("csrf",null,200).body()).get("token").asString();
        var requests=java.util.stream.Stream.of("A","B").map(ref->client.sendAsync(
            HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api"+path))
            .header("X-CSRF-TOKEN",token).header("Content-Type","application/json")
            .POST(HttpRequest.BodyPublishers.ofString(next.replace(key,UUID.randomUUID().toString())
                .replace("TEST-1","TEST-"+ref))).build(),HttpResponse.BodyHandlers.ofString())).toList();
        assertEquals(java.util.List.of(200,409),requests.stream().map(f->f.join().statusCode()).sorted().toList());
        String last=next.replace(key,UUID.randomUUID().toString()).replace("previous\":1","previous\":2")
                .replace("TEST-1","TEST-FINAL").replace("5000.25","7499.50");
        var conflict=submitTogether(path,last,last.replace("TEST-FINAL","TEST-ALTERNATE"));
        assertEquals(java.util.List.of(200,409),conflict.stream().map(HttpResponse::statusCode).sorted().toList());
        int winner=conflict.getFirst().statusCode()==200 ? 0 : 1;
        String accepted=winner==0 ? last : last.replace("TEST-FINAL","TEST-ALTERNATE");
        assertEquals(conflict.get(winner).body(),api("POST",path,accepted,200));
        assertEquals(3,admin.queryForObject("select count(*) from payments where tenant_id=? and quote_id=?",
                Integer.class,business,UUID.fromString(quote)));
        // Retrying the advance after settlement must return its original receipt.
        assertEquals(receipt,api("POST",path,advance,200));
        api("POST",path,advance.replace("TEST-1","TEST-CHANGED"),409);
        var ledger=json.readTree(api("GET",path,null,200));
        assertEquals(3,ledger.get("receipts").size());
        assertEquals(12499.75,ledger.get("receipts").get(2).get("balance_after").asDouble());
        assertEquals(17500,ledger.get("paid").asInt());
        assertEquals(0,ledger.get("balance").asInt());
    }

    void calendar(String enquiry,String space,String other) throws Exception {
        String first = json.readTree(api("POST","/contacts/enquiries",enquiry,201)).get("id").asString();
        String second = json.readTree(api("POST","/contacts/enquiries",enquiry,201)).get("id").asString();
        String period = """
                {"start":"2027-04-12T09:00","end":"2027-04-14T01:00","spaces":["%s"]}
                """.formatted(space);
        String check = "/calendar/check";
        String confirm = "/calendar/confirm/";
        api("POST",check,period.replace("04-14","04-11"),400);
        api("POST",check,period.replace("09:00","09:00:01"),400);
        api("POST",check,period.replace("2027-04-14T01:00","2027-04-12T09:00"),400);
        api("POST",confirm+first,period,412);
        for(String lead : java.util.List.of(first,second)) {
            String quote="/quotes/"+lead;
            api("POST",quote,"""
                {"previous":0,"currency":"INR","items":[{"description":"Rental","rate":500,"quantity":1}],
                 "total":500,"terms":"","note":""}
                """,201);
            api("POST",quote+"/1/accept","{}",204);
            api("POST",confirm+lead,period,412);
            String q=json.readTree(api("GET",quote,null,200)).get("history").get(0).get("id").asString();
            api("POST","/payments/"+lead,payment(q,0,100),200);
        }
        assertTrue(json.readTree(api("POST",check,period,200)).isEmpty());
        String token=json.readTree(call("csrf",null,200).body()).get("token").asString();
        var attempts=java.util.stream.Stream.of(first,second).map(id->client.sendAsync(
                HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api"+confirm+id))
                    .header("X-CSRF-TOKEN",token).header("Content-Type","application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(period)).build(),HttpResponse.BodyHandlers.ofString())).toList();
        var results=attempts.stream().map(f->f.join().statusCode()).sorted().toList();
        assertEquals(java.util.List.of(201,409),results);
        String remaining=attempts.getFirst().join().statusCode()==201?second:first;
        String both=period.replace(space,other+"\",\""+space);
        api("POST",confirm+remaining,both,409);
        // A failed two-space confirmation must leave no partial booking or history entry.
        var afterConflict = json.readTree(api("GET","/bookings",null,200));
        assertEquals(1,afterConflict.get("bookings").size());
        assertEquals(1,afterConflict.get("history").size());
        assertTrue(json.readTree(api("POST",check,period.replace(space,other),200)).isEmpty());
        var conflict=json.readTree(api("POST",check,period.replace("04-12","04-13"),200));
        assertEquals(1,conflict.size());
        String id=conflict.get(0).get("id").asString();
        String next=period.replace("04-14T01:00","04-14T07:00").replace("04-12T09:00","04-14T01:00");
        assertTrue(json.readTree(api("POST",check,next,200)).isEmpty());
        api("POST","/calendar/"+id+"/cancel","{}",204);
        String booked=json.readTree(api("POST",confirm+remaining,both,201)).get("id").asString();
        assertEquals(2,json.readTree(api("GET","/calendar?start=2027-04-13T00:00&end=2027-04-14T00:00",null,200)).size());
        String path="/bookings/"+booked;
        if (otherBooking != null) {
            api("POST","/bookings/"+otherBooking+"/stage","{\"stage\":\"Preparing\"}",404);
            api("POST","/bookings/"+otherBooking+"/reserve",
                "{\"item\":\""+UUID.randomUUID()+"\",\"quantity\":1}",404);
        }
        api("POST",path+"/stage","{\"stage\":\"Closed\"}",409);
        String directory="/bookings/staff";
        String member="""
            {"name":"Anita","job":"Manager","phone":""}
            """;
        api("POST",directory,member,200);
        api("POST",directory,member.replace("Anita","Sana"),200);
        api("POST",directory,member.replace("Anita","Third"),422);
        var team=json.readTree(api("GET","/bookings",null,200)).get("staff");
        assertEquals(2,team.size());
        String firstStaff=team.get(0).get("id").asString();
        String secondStaff=team.get(1).get("id").asString();
        String assignment="""
            {"title":"Prepare stage","staffId":"%s","dueOn":"2027-04-14"}
            """;
        api("POST",path+"/tasks",assignment.formatted(UUID.randomUUID()),409);
        api("POST",path+"/tasks",assignment.formatted(firstStaff),200);
        api("PUT",directory+"/"+firstStaff+"/active?active=false","{}",409);
        api("POST","/bookings/items","{\"name\":\"Chair\",\"quantity\":20,\"category\":\"Furniture & seating\"}",200);
        var list=json.readTree(api("GET","/bookings",null,200));
        assertEquals(2,list.get("bookings").size());
        String task=list.get("tasks").get(0).get("id").asString();
        if (previousTask != null) {
            var before = TenantState.capture(admin, business);
            api("PUT",path+"/tasks/"+previousTask+"?done=true","{}",409);
            api("PUT",path+"/tasks/"+previousTask+"/assignment","{\"staffId\":\""+firstStaff+"\"}",409);
            api("PUT",path+"/tasks/"+task+"/assignment","{\"staffId\":\""+otherStaff+"\"}",409);
            api("POST",path+"/tasks",assignment.formatted(otherStaff),409);
            before.assertUnchanged(admin);
        }
        previousTask = task;
        assertEquals("2027-04-14",list.get("tasks").get(0).get("due_on").asString());
        api("PUT",path+"/tasks/"+task+"/assignment","{\"staffId\":\""+secondStaff+"\"}",200);
        api("PUT",directory+"/"+firstStaff+"/active?active=false","{}",200);
        api("POST",path+"/tasks",assignment.formatted(firstStaff),409);
        api("PUT",directory+"/"+secondStaff,member.replace("Anita","Sarah"),200);
        assertEquals("Sarah",json.readTree(api("GET","/bookings",null,200)).get("tasks").get(0).get("assignee").asString());
        assertEquals("Furniture & seating",list.get("items").get(0).get("category").asString());
        String item=list.get("items").get(0).get("id").asString();
        String stock=path+"/stock/"+item;
        if (previousItem != null) {
            var before = TenantState.capture(admin, business);
            api("POST",path+"/reserve","{\"item\":\""+previousItem+"\",\"quantity\":1}",409);
            api("POST",path+"/stock/"+previousItem+"/release","{}",409);
            before.assertUnchanged(admin);
        }
        previousItem = item;
        var beforeReservation = TenantState.capture(admin,business);
        for (String units : java.util.List.of("0","-1","1000001")) {
            api("POST",path+"/reserve","{\"item\":\""+item+"\",\"quantity\":"+units+"}",400);
        }
        beforeReservation.assertUnchanged(admin);
        api("POST",path+"/reserve","{\"item\":\""+item+"\",\"quantity\":21}",409);
        api("POST",path+"/reserve","{\"item\":\""+item+"\",\"quantity\":20}",200);
        String stageUrl="/employee"+path+"/stage";
        api("POST",stock+"/release","{}",200);
        api("POST",path+"/reserve","{\"item\":\""+item+"\",\"quantity\":20}",200);
        String prepare="{\"stage\":\"Preparing\"}";
        String start="{\"stage\":\"In progress\"}";
        String finishEvent="{\"stage\":\"Completed\"}";
        if(otherBooking!=null) api("POST",path+"/stage",prepare,200);
        api("POST",path+"/stage","{\"stage\":\"In progress\"}",409);
        String access=directory+"/"+secondStaff+"/access?action=";
        var invite=json.readTree(api("POST",access+"invite","{}",200));
        String secret=UUID.randomUUID().toString();
        String activation="{\"code\":\""+invite.get("code").asString()+"\",\"password\":\""+secret+"\"}";
        var ownerClient=client;
        client=HttpClient.newBuilder().cookieHandler(new CookieManager()).build();
        call("activate-staff",activation,201);
        call("activate-staff",activation,400);
        String credentials="username="+invite.get("login_id").asString()+"&password="+secret;
        call("login",credentials,204);
        call("renewal","{}",403);
        admin.update("update tenants set subscription_hold='Suspended' where id=?",business);
        if (firstBusiness != null) {
            var before = TenantState.capture(admin, business);
            matrix.expect(session(), 403, AuthorizationMatrix.WORKSPACE);
            matrix.expect(session(), 403, AuthorizationMatrix.Group.EMPLOYEE);
            before.assertUnchanged(admin);
        }
        call("me",null,403);
        api("PUT","/employee/tasks/"+task,"{}",403);
        admin.update("update tenants set subscription_hold=null where id=?",business);
        var employee=json.readTree(call("me",null,200).body());
        assertEquals("STAFF",employee.get("role_code").asString());
        AuthorizationMatrix.projection(employee);
        checkEmployeeMatrix();
        call("sessions",null,403);
        assertEquals(1,employee.get("tasks").size());
        assertEquals(task,employee.get("tasks").get(0).get("id").asString());
        api("GET","/bookings",null,403);
        api("GET","/bookings/reports?from=2027-04-12&to=2027-04-13",null,403);
        api("PUT",path+"/cost","{\"amount\":100,\"revision\":0}",403);
        api("GET","/contacts",null,403);
        api("PUT","/employee/tasks/"+UUID.randomUUID(),"{}",409);
        api("PUT","/employee/tasks/"+task,"{}",200);
        api("PUT","/employee/tasks/"+task,"{}",409);
        api(ownerClient,"PUT",path+"/tasks/"+task+"?done=false","{}",200);
        String changeRole=directory+"/"+secondStaff+"/role";
        String change="{\"expected\":\"%s\",\"role\":\"%s\"}";
        api("GET","/bookings/security",null,403);
        api("PUT",changeRole,change.formatted("STAFF","EVENT_MANAGER"),403);
        String signOut=directory+"/"+secondStaff+"/sign-out";
        api("POST",signOut,"{}",403);
        var employeeClient=client;
        client=ownerClient;
        if(otherStaff!=null)api("POST",directory+"/"+otherStaff+"/sign-out","{}",409);
        api("POST",signOut,"{}",200);
        var activity=json.readTree(api("GET","/bookings/security",null,200)).get("activity");
        assertTrue(activity.size()>=2);
        assertTrue(activity.get(0).hasNonNull("actor"));
        assertEquals(secondStaff,activity.get(1).get("staff_id").asText());
        client=employeeClient;
        call("me",null,403);
        checkEmployeeMatrix();
        call("login",credentials,204);
        client=ownerClient;
        api("PUT",changeRole,change.formatted("STAFF","OWNER"),400);
        api("PUT",directory+"/"+firstStaff+"/role",change.formatted("STAFF","STOCK_VIEWER"),409);
        if(otherStaff!=null)api("PUT",directory+"/"+otherStaff+"/role",change.formatted("STAFF","STOCK_VIEWER"),409);
        otherStaff=secondStaff;
        api("PUT",directory+"/"+firstStaff+"/active?active=true","{}",200);
        api("PUT",path+"/tasks/"+task+"/assignment","{\"staffId\":\""+firstStaff+"\"}",200);
        client=employeeClient;
        api("PUT","/employee/tasks/"+task,"{}",409);
        String previousRole="STAFF";
        for(String role:java.util.List.of("STOCK_VIEWER","ACCOUNTS_VIEWER","EVENT_MANAGER","STAFF")) {
            client=ownerClient;
            api("PUT",changeRole,change.formatted(previousRole,role),200);
            api("PUT",changeRole,change.formatted(previousRole,role),409);
            client=employeeClient;
            call("me",null,403);
            api("PUT","/employee/tasks/"+task,"{}",409);
            call("login",credentials,204);
            // Ensure the month-to-date projection is exercised even years after the fixture dates.
            if (role.equals("ACCOUNTS_VIEWER")) {
                assertEquals(1,admin.update("update payments set received_on=(now() at time zone 'Asia/Kolkata')::date " +
                        "where tenant_id=? and receipt_id=?", business, previousReceipt));
            }
            var scoped=json.readTree(call("me",null,200).body());
            switch (role) {
                case "EVENT_MANAGER" -> AuthorizationMatrix.projection(scoped, TEAM);
                case "STOCK_VIEWER" -> AuthorizationMatrix.projection(scoped, STOCK);
                case "ACCOUNTS_VIEWER" -> AuthorizationMatrix.projection(scoped, COLLECTIONS);
                case "STAFF" -> AuthorizationMatrix.projection(scoped);
                default -> fail("Missing staff projection");
            }
            checkEmployeeMatrix();
            if (role.equals("ACCOUNTS_VIEWER")) {
                assertEquals(1, admin.update("update payments set received_on=date '2025-01-01' where tenant_id=? and receipt_id=?",
                        business, previousReceipt));
            }
            assertEquals(role,scoped.get("role_code").asString());
            assertEquals(role.equals("EVENT_MANAGER")?1:0,scoped.get("tasks").size());
            assertEquals(role.equals("STOCK_VIEWER"),scoped.get("stock").isArray());
            assertEquals(role.equals("ACCOUNTS_VIEWER"),scoped.get("collections").isArray());
            if(role.equals("STOCK_VIEWER")) assertEquals(1,scoped.get("stock").size());
            api("GET","/bookings",null,403);
            api("GET","/bookings/security",null,403);
            api("PUT","/employee/tasks/"+task,"{}",role.equals("EVENT_MANAGER")?200:409);
            previousRole=role;
        }
        client=ownerClient;
        assertEquals(4,json.readTree(api("GET","/bookings/security",null,200)).get("history").size());
        String customBody="{\"name\":\"Floor lead\",\"team\":true,\"stock\":true,\"collections\":false}";
        String editBody="{\"revision\":1,\"team\":true,\"stock\":false,\"collections\":false,\"archived\":false,\"bookings\":true,\"quotations\":false,\"manageStages\":false}";
        if(otherRole!=null) {
            api("PUT",changeRole,change.formatted("STAFF",otherRole),409);
            api("PUT","/bookings/roles/"+otherRole,editBody,409);
        }
        api("POST","/bookings/roles",customBody,200);
        api("POST","/bookings/roles",customBody,409);
        api("POST","/bookings/roles",customBody.replace("Floor lead","Owner"),400);
        var customRoles=json.readTree(api("GET","/bookings/security",null,200)).get("custom");
        assertEquals(1,customRoles.size());
        otherRole=customRoles.get(0).get("code").asString();
        api("PUT",changeRole,change.formatted("STAFF",otherRole),200);
        client=employeeClient;
        call("me",null,403);
        call("login",credentials,204);
        var combined=json.readTree(call("me",null,200).body());
        AuthorizationMatrix.projection(combined, TEAM, STOCK);
        checkEmployeeMatrix();
        assertEquals("Floor lead",combined.get("role_name").asString());
        assertTrue(combined.get("stock").isArray());
        assertTrue(combined.get("collections").isNull());
        assertTrue(combined.get("bookings").isNull() && combined.get("quotations").isNull());
        assertEquals(1,combined.get("tasks").size());
        api("POST","/bookings/roles",customBody,403);
        String editUrl="/bookings/roles/"+otherRole;
        api("PUT",editUrl,editBody,403);
        client=ownerClient;
        String taskUrl=path+"/tasks/"+task+"?done=";
        api("PUT",taskUrl+"false","{}",200);
        client=employeeClient;
        api("PUT","/employee/tasks/"+task,"{}",200);
        client=ownerClient;
        var events=json.readTree(json.readTree(api("GET","/bookings",null,200)).get("tasks").get(0).get("timeline").asString());
        assertEquals(5,events.size());
        assertEquals(secondStaff,events.get(4).get("actor").asString());
        assertTrue(events.get(4).get("done").asBoolean());
        assertEquals("Owner",events.get(3).get("label").asString());
        assertFalse(events.get(3).get("done").asBoolean());
        assertEquals(secondStaff,events.get(0).get("actor").asString());
        assertFalse(events.get(1).get("done").asBoolean());
        assertEquals("Owner",events.get(1).get("label").asString());
        api("PUT",editUrl,editBody.replace("archived\":false","archived\":true"),409);
        api("PUT",editUrl,editBody,200);
        api("PUT",editUrl,editBody,409);
        assertEquals(1,json.readTree(api("GET","/bookings/security",null,200)).get("edits").size());
        client=employeeClient;
        call("me",null,403);
        call("login",credentials,204);
        var schedule=json.readTree(call("me",null,200).body());
        AuthorizationMatrix.projection(schedule, TEAM, BOOKINGS);
        checkEmployeeMatrix();
        assertTrue(schedule.get("stock").isNull() && schedule.get("quotations").isNull());
        assertEquals(1,schedule.get("bookings").size());
        assertFalse(schedule.get("manage_stages").asBoolean());
        api("POST",stageUrl,prepare,409);
        var entry=schedule.get("bookings").get(0);
        assertEquals(booked,entry.get("id").asString());
        assertFalse(entry.has("phone")||entry.has("paid")||entry.has("agreed"));
        assertTrue(entry.get("spaces").asString().contains(", "));
        client=ownerClient;
        String quoteOnly=editBody.replace(":1,",":2,").replace("bookings\":true","bookings\":false").replace("quotations\":false","quotations\":true");
        api("PUT",editUrl,quoteOnly,200);
        client=employeeClient;
        call("me",null,403);
        call("login",credentials,204);
        var prices=json.readTree(call("me",null,200).body());
        AuthorizationMatrix.projection(prices, TEAM, QUOTATIONS);
        checkEmployeeMatrix();
        assertTrue(prices.get("bookings").isNull()&&prices.get("collections").isNull());
        assertFalse(prices.get("quotations").isEmpty());
        for(var row:prices.get("quotations")) {
            assertTrue(row.has("offered_total"));
            assertFalse(row.has("snapshot")||row.has("internal_note")||row.has("phone"));
        }
        api("GET","/bookings/operating?from=2027-04-01&to=2027-04-30",null,403);
        api("POST","/bookings/operating","{}",403);
        api("GET","/bookings/expenses",null,403);
        api("PUT",path+"/expenses","{}",403);
        api("GET","/quotes/"+remaining,null,403);
        api("GET","/bookings",null,403);
        client=ownerClient;
        String manager=editBody.replace(":1,",":3,").replace("manageStages\":false","manageStages\":true");
        api("PUT",editUrl,manager,200);
        client=employeeClient;
        api("POST",stageUrl,prepare,409);
        call("login",credentials,204);
        AuthorizationMatrix.projection(json.readTree(call("me",null,200).body()), TEAM, BOOKINGS, STAGES);
        matrix.requireCsrf(client, port, AuthorizationMatrix.Group.EMPLOYEE);
        checkEmployeeMatrix();
        if(otherBooking==null) api("POST",stageUrl,prepare,200);
        else api("POST","/employee/bookings/"+otherBooking+"/stage",prepare,409);
        otherBooking=booked;
        api("POST",stageUrl,prepare,409);
        api("POST",stageUrl,finishEvent,409);
        api("POST",stageUrl,start,409);
        client=ownerClient;
        api("POST",stock+"/issue","{}",200);
        api("POST","/calendar/"+booked+"/cancel","{}",409);
        client=employeeClient;
        api("POST",stageUrl,start,200);
        api("POST",stageUrl,start,409);
        api("POST",stageUrl,finishEvent,200);
        api("POST",stageUrl,"{\"stage\":\"Closed\"}",409);
        api("POST",stageUrl,"{\"stage\":\"Cancelled\"}",409);
        client=ownerClient;
        boolean attributed=false;
        for(var h:json.readTree(api("GET","/bookings",null,200)).get("history"))
            if(h.get("booking_id").asString().equals(booked)&&h.get("stage").asString().equals("Completed"))
                attributed=secondStaff.equals(h.get("staff_actor").asString());
        assertTrue(attributed);
        api("PUT",changeRole,change.formatted(otherRole,"STAFF"),200);
        api("PUT",editUrl,editBody.replace(":1,",":4,").replace("archived\":false","archived\":true"),200);
        api("PUT",changeRole,change.formatted("STAFF",otherRole),409);
        api("POST",access+"revoke","{}",200);
        client=employeeClient;
        call("me",null,403);
        checkEmployeeMatrix();
        api("PUT","/employee/tasks/"+task,"{}",409);
        api("POST",stageUrl,start,409);
        call("login",credentials,401);
        client=ownerClient;
        if (firstBusiness != null) checkInactiveStaff(directory + "/" + secondStaff);
        assertEquals(true,json.readTree(api("GET","/bookings",null,200)).get("tasks").get(0).get("done").asBoolean());

        api("POST",stock+"/return","{\"returned\":19,\"damaged\":0,\"missing\":0,\"consumed\":0}",409);
        api("POST",stock+"/return","{\"returned\":17,\"damaged\":1,\"missing\":1,\"consumed\":1}",200);
        api("POST",path+"/stage","{\"stage\":\"Closed\"}",409);
        String q=json.readTree(api("GET","/quotes/"+remaining,null,200)).get("history").get(0).get("id").asString();
        api("POST","/payments/"+remaining,payment(q,1,400),200);
        api("POST",path+"/stage","{\"stage\":\"Closed\"}",200);
        api("POST",path+"/stage","{\"stage\":\"Closed\"}",409);
        var stages = new java.util.ArrayList<String>();
        for (var row : json.readTree(api("GET","/bookings",null,200)).get("history")) {
            if (booked.equals(row.get("booking_id").asString())) stages.add(row.get("stage").asString());
        }
        assertEquals(java.util.List.of("Confirmed","Preparing","In progress","Completed","Closed"), stages);
        api("POST","/calendar/"+booked+"/cancel","{}",409);
        assertEquals(17,json.readTree(api("GET","/bookings",null,200)).get("items").get(0).get("quantity").asInt());
        String receiptPath="/bookings/items/"+item+"/receive";
        String delivery="{\"reference\":\"INV-42\",\"quantity\":5}";
        // Force the second write to fail. The receipt and its reference must roll back too.
        assertEquals(1, admin.update("update stock_items set quantity=? where tenant_id=? and id=?",
            Integer.MAX_VALUE, business, UUID.fromString(item)));
        api("POST",receiptPath,delivery,409);
        assertTrue(json.readTree(api("GET","/bookings/receipts",null,200)).isEmpty());
        assertEquals(1, admin.update("update stock_items set quantity=17 where tenant_id=? and id=?",
            business, UUID.fromString(item)));
        api("POST",receiptPath,delivery,200);
        api("POST",receiptPath,delivery.replace("INV","inv"),409);
        api("POST",receiptPath,delivery.replace(":5",":0"),400);
        assertEquals(1,json.readTree(api("GET","/bookings/receipts",null,200)).size());
        assertEquals(22,json.readTree(api("GET","/bookings",null,200)).get("items").get(0).get("quantity").asInt());
        api("POST","/bookings/items/"+item+"/details","""
            {"category":"Furniture","unit":"piece","minimum":25,"cost":640.50}
            """,200);
        api("POST","/bookings/suppliers","{\"name\":\"Acme\",\"contact\":\"Store\"}",200);
        var register=json.readTree(api("GET","/bookings",null,200));
        assertEquals("Furniture",register.get("items").get(0).get("category").asString());
        assertEquals(1,register.get("suppliers").size());
        String supplier=register.get("suppliers").get(0).get("id").asString();
        String invoice="""
            {"reference":"42B","quantity":2,"supplier":"%s","purchaseCost":450.25}
            """;
        var beforeDelivery = TenantState.capture(admin,business);
        api("POST",receiptPath,invoice.formatted(supplier).replace("\"quantity\":2","\"quantity\":2.5"),400);
        for (String value : java.util.List.of("-0.01","0.001","10000000000.00")) {
            api("POST",receiptPath,invoice.formatted(supplier).replace("450.25",value),400);
        }
        beforeDelivery.assertUnchanged(admin);
        api("POST",receiptPath,invoice.formatted(UUID.randomUUID()),409);
        if (previousSupplier != null) api("POST",receiptPath,invoice.formatted(previousSupplier),409);
        previousSupplier = supplier;
        api("POST",receiptPath,invoice.formatted(supplier),200);
        String repair="{\"kind\":\"damaged\",\"quantity\":1,\"previous\":0}";
        api("POST",stock+"/recover",repair.replace("damaged","consumed"),400);
        api("POST",stock+"/recover",repair,200);
        api("POST",stock+"/recover",repair,409);
        api("POST",stock+"/recover",repair.replace("damaged","missing"),200);
        register=json.readTree(api("GET","/bookings",null,200));
        assertEquals(26,register.get("items").get(0).get("quantity").asInt());
        assertEquals(2,register.get("recoveries").size());
        String reports="/bookings/reports?from=";
        String april=reports+"2027-04-01&to=2027-05-31";
        var analytics=json.readTree(api("GET",april,null,200));
        assertTrue(analytics.get("costs").get(0).get("direct_cost").isNull());
        assertTrue(analytics.get("operating").get("statements").get(0).get("profit").isNull());
        assertEquals(2,analytics.get("trend").size());
        assertEquals(500,analytics.get("trend").get(0).get("sales").asInt());
        assertEquals(0,analytics.get("trend").get(1).get("sales").asInt());
        var comparison=json.readTree(api("GET",reports+"2028-04-01&to=2028-04-30&summary=true",null,200));
        assertEquals(500,comparison.get("trend").get(0).get("previous_sales").asInt());
        var beforeCost = TenantState.capture(admin,business);
        api("PUT",path+"/cost","{\"amount\":125.25,\"revision\":0.5}",400);
        for (String value : java.util.List.of("-1","125.255","100000000000000.00")) {
            api("PUT",path+"/cost","{\"amount\":"+value+",\"revision\":0}",400);
        }
        beforeCost.assertUnchanged(admin);
        String costBody="{\"amount\":125.25,\"revision\":0}";
        api("PUT",path+"/cost",costBody,200);
        api("PUT",path+"/cost",costBody,409);
        analytics=json.readTree(api("GET",april,null,200));
        assertEquals(374.75,analytics.get("costs").get(0).get("contribution").asDouble());
        String sheet="""
            {"revision":1,"lines":[
            {"date":"2027-04-12","category":"Labour","payee":"Crew","description":"Setup","amount":100},
            {"date":"2027-04-13","category":"Transport","payee":"","description":"Pickup","amount":25.25}]}
            """;
        if(foreignExpense!=null) {
            assertTrue(json.readTree(api("GET",foreignExpense,null,200)).isEmpty());
            api("PUT",foreignExpense,sheet,404);
        }
        foreignExpense=path+"/expenses";
        var beforeLines = TenantState.capture(admin,business);
        for (String value : java.util.List.of("-1","0","25.255","99999999999999.99")) {
            // Even a valid single line must be rejected when the sum exceeds the ledger's precision.
            api("PUT",foreignExpense,sheet.replace("25.25",value),400);
        }
        beforeLines.assertUnchanged(admin);
        api("PUT",foreignExpense,sheet,200);
        api("PUT",foreignExpense,sheet,409);
        api("PUT",path+"/cost","{\"amount\":10,\"revision\":2}",409);
        var costed=json.readTree(api("GET",april,null,200)).get("costs").get(0);
        assertEquals(374.75,costed.get("contribution").asDouble());
        assertTrue(costed.get("itemised").asBoolean());
        api("PUT",foreignExpense,sheet.replace(":1,",":2,").replace("25.25","30.50"),200);
        var savedLines=json.readTree(api("GET",foreignExpense,null,200));
        assertEquals(4,savedLines.size());
        assertEquals(125.25,savedLines.get(0).get("previous_total").asDouble());
        assertEquals(369.5,json.readTree(api("GET",april,null,200)).get("costs").get(0).get("contribution").asDouble());
        assertEquals(1,json.readTree(api("GET","/bookings/expenses",null,200)).size());
        String op="/bookings/operating";
        String periodOp=op+"?from=2027-01-01&to=2027-04-30";
        assertTrue(json.readTree(api("GET",periodOp,null,200)).get("register").isEmpty());
        if(previousRent!=null)api("PUT",op+"/"+previousRent+"/stop?effective=2027-02-01","{}",409);
        previousRent=UUID.randomUUID().toString();
        String currency=costed.get("currency").asString();
        String rent="""
            {"id":"%s","category":"Rent","description":"Premises","payee":"","currency":"%s","amount":100,
             "first":"2027-01-31","frequency":"Monthly","last":"2027-04-30"}
            """.formatted(previousRent,currency);
        var beforeRent = TenantState.capture(admin,business);
        for (String value : java.util.List.of("-1","0","100.001","100000000000000.00")) {
            api("POST",op,rent.replace(":100",":"+value),400);
        }
        beforeRent.assertUnchanged(admin);
        api("POST",op,rent,200);
        api("POST",op,rent,409);
        var statement=json.readTree(api("GET",periodOp,null,200));
        assertEquals(4,statement.get("rows").size());
        assertEquals("2027-02-28",statement.get("rows").get(2).get("date").asString());
        assertEquals("2027-03-31",statement.get("rows").get(1).get("date").asString());
        assertEquals(-30.5,statement.get("statements").get(0).get("profit").asDouble());
        String stop=op+"/"+previousRent+"/stop?effective=2027-04-01";
        api("PUT",stop,"{}",200);
        api("PUT",stop,"{}",409);
        String once=rent.replace(previousRent,UUID.randomUUID().toString()).replace("2027-01-31","2027-04-01")
            .replace("Monthly","Once").replace("\"2027-04-30\"","null");
        api("POST",op,once,200);
        api("POST",op,once.replace("Once","Yearly").replace("2027-04-01","2026-04-01")
            .replace(currency,currency.equals("USD")?"INR":"USD").replaceFirst("[a-f0-9-]{36}",UUID.randomUUID().toString()),200);
        var totals=json.readTree(api("GET",april,null,200)).get("operating").get("statements");
        var detailed=json.readTree(api("GET",op+"?from=2027-04-01&to=2027-05-31",null,200));
        assertEquals(detailed.get("statements"),totals);
        assertEquals(2,totals.size());
        for(var t:totals)assertEquals(currency.equals(t.get("currency").asString())?269.5:-100.0,t.get("profit").asDouble());
        var todayIST=java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata"));
        var funnel=json.readTree(api("GET",reports+todayIST+"&to="+todayIST,null,200)).get("conversion");
        int conversions=0;
        for(var row:funnel) conversions+=row.get("converted").asInt();
        assertEquals(1,conversions);
        api("GET",reports+"2027-04-13&to=2027-04-12",null,400);
        api("GET",reports+"2026-01-01&to=2027-04-12",null,400);
        var report=json.readTree(api("GET",reports+"2027-04-13&to=2027-04-13",null,200));
        assertEquals(2,report.get("events").size());
        // Both overlapping events belong in the register, but neither starts on day two.
        assertTrue(report.get("costs").isEmpty());
        assertEquals(1,report.get("totals").size());
        assertEquals(0,report.get("totals").get(0).get("collected").asInt());
        assertEquals(500,report.get("totals").get(0).get("agreed").asInt());
        assertEquals(0,report.get("totals").get(0).get("balance").asInt());
        assertEquals(0,report.get("collections").size());
        assertEquals(24,report.get("spaces").get(0).get("hours").asInt());
        assertEquals(24,report.get("spaces").get(1).get("hours").asInt());
        assertEquals(1,report.get("inventory").get(0).get("damaged").asInt());
        assertEquals(1,report.get("team").get(0).get("completed").asInt());
        var receiptsReport=json.readTree(api("GET",reports+"2025-01-01&to=2025-01-01",null,200));
        assertEquals(0,receiptsReport.get("events").size());
        assertFalse(receiptsReport.get("spaces").isEmpty());
        for (var spaceRow : receiptsReport.get("spaces"))
            assertEquals(0.0,spaceRow.get("hours").asDouble());
        // Include both advances, including the one on the cancelled booking, exactly once.
        assertEquals(1,receiptsReport.get("totals").size());
        var total = receiptsReport.get("totals").get(0);
        assertEquals("INR",total.get("currency").asString());
        assertEquals(18100.00,total.get("collected").asDouble());
        assertEquals(2,receiptsReport.get("collections").size());
        for (var collection : receiptsReport.get("collections")) {
            String method = collection.get("method").asString();
            assertTrue(java.util.Set.of("Cash","UPI").contains(method));
            assertEquals(3,collection.get("receipts").asInt());
            assertEquals(method.equals("Cash") ? 600.00 : 17500.00,collection.get("amount").asDouble());
        }
        var stored = admin.queryForObject("""
            select sum(amount) from payments where tenant_id=? and received_on=date '2025-01-01'
            """, java.math.BigDecimal.class,business);
        assertEquals(new java.math.BigDecimal("18100.00"),stored);
    }

    String payment(String q,int previous,int amount) {
        return """
            {"quoteId":"%s","requestId":"%s","previous":%d,"amount":%d,"receivedOn":"2025-01-01","method":"Cash","reference":""}
            """.formatted(q,UUID.randomUUID(),previous,amount);
    }
}
