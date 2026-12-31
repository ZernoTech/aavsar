package com.zernotech.aavsar;

import java.io.IOException;
import java.net.*;
import java.net.http.*;
import java.nio.file.*;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.sql.DriverManager;
import java.time.Duration;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import javax.net.ssl.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

/** Run only via test-local.ps1 -HostedOnly. Exercise the real release entry point and TLS connector. */
@EnabledIfEnvironmentVariable(named="AAVSAR_HOSTED_CHECK", matches="true")
class HostedServiceTests {
    @TempDir Path temp;
    private final String password = UUID.randomUUID().toString();
    private final String secret = UUID.randomUUID().toString();
    private final JsonMapper json = new JsonMapper();
    private final InetAddress host = InetAddress.getLoopbackAddress();
    private String origin;
    private KeyStore server, operator, other;
    private final CookieManager ownerCookies = new CookieManager();
    private final CookieManager operatorCookies = new CookieManager();
    private final String ownerPassword = UUID.randomUUID().toString();
    private final String ownerAddress = UUID.randomUUID() + "@example.test";

    @Test void isolatedHostedProfiles() throws Exception {
        verifyFixture();
        server = keyPair("server");
        operator = keyPair("operator");
        other = keyPair("other");
        try (var out = Files.newOutputStream(temp.resolve("clients.p12"))) {
            trust(operator, other).store(out, password.toCharArray());
        }
        refuse("runtime", "AAVSAR_DEPLOYMENT", "local", "Release archives cannot enter local mode");
        refuse("runtime", "ZERNO_MAIL_MODE", "preview", "Local login and preview mail cannot be used");
        refuse("runtime", "AAVSAR_TEST_FIXTURES", "true", "Fixture configuration is forbidden");
        refuse("platform", "ZERNO_LOCAL_LOGIN", "true", "Local login and preview mail cannot be used");
        run("platform", operator, this::operatorChecks);
        // Restart with a replacement pin. Both certificates are still trusted at the TLS level.
        run("platform", other, () -> {
            try (var retired = client(operator,new CookieManager());
                 var replacement = client(other,operatorCookies)) {
                request(retired,"/login",null,null,403);
                requireCookie(operatorCookies, "ZERNOSESSION");
                request(replacement,"/platform/session",null,null,302);
                request(replacement,"/login",null,null,200);
            }
        });
        run("runtime", null, this::ownerChecks);
        run("runtime", null, () -> {
            try (var returning = client(null, ownerCookies)) {
                requireCookie(ownerCookies, "JSESSIONID");
                request(returning,"/api/auth/me",null,null,401);
                request(returning,"/api/venues",null,null,401);
                signInOwner(returning);
                var sessions = json.readTree(request(returning,"/api/auth/sessions",null,null,200).body());
                assertEquals(1, sessions.get("devices").size());
                verifyReceiptAfterRestart(returning);
            }
        });
    }

    private void verifyFixture() throws Exception {
        String port = System.getenv("PGPORT");
        assertTrue(Integer.parseInt(port) > 1024 && !port.equals("5432"));
        String url = "jdbc:postgresql://127.0.0.1:" + port + "/aavsar_db";
        assertEquals(url, System.getenv("DB_URL"));
        Path root = Path.of(System.getenv("AAVSAR_HOSTED_ROOT")).toRealPath();
        assertEquals(Path.of("target").toRealPath(), root.getParent());
        assertTrue(root.getFileName().toString().matches("qa-[a-f0-9]{32}"));
        try (var db = DriverManager.getConnection(url, "postgres", System.getenv("PGPASSWORD"));
             var statement = db.createStatement();
             var rs = statement.executeQuery("select current_setting('data_directory') from pg_roles where rolname='aavsar_test_reader'")) {
            assertTrue(rs.next());
            assertTrue(Files.isSameFile(root.resolve("data"), Path.of(rs.getString(1))));
        }
    }

    private KeyStore keyPair(String alias) throws Exception {
        Path store = temp.resolve(alias + ".p12");
        var cmd = new ProcessBuilder(Path.of(System.getProperty("java.home"),"bin","keytool.exe").toString(),
                "-genkeypair","-alias",alias,"-storetype","PKCS12","-keystore",store.toString(),
                "-storepass:env","STORE_SECRET","-keyalg","EC","-groupname","secp256r1",
                "-validity","1","-dname","CN=" + alias,"-ext","SAN=IP:127.0.0.1");
        cmd.environment().put("STORE_SECRET",password);
        var process = cmd.redirectErrorStream(true).redirectOutput(temp.resolve("keytool.log").toFile()).start();
        try {
            assertTrue(process.waitFor(30, TimeUnit.SECONDS));
            assertEquals(0, process.exitValue());
        } finally {
            if (process.isAlive()) process.destroyForcibly().waitFor();
        }
        return KeyStore.getInstance(store.toFile(),password.toCharArray());
    }

    private KeyStore trust(KeyStore... identities) throws Exception {
        var store = KeyStore.getInstance("PKCS12");
        store.load(null, null);
        for (var identity : identities) {
            String alias = identity.aliases().nextElement();
            store.setCertificateEntry(alias,identity.getCertificate(alias));
        }
        return store;
    }

    private HttpClient client(KeyStore identity, CookieManager cookies) throws Exception {
        var trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        trust.init(trust(server));
        KeyManager[] keys = {};
        if (identity != null) {
            var km = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
            km.init(identity,password.toCharArray());
            keys = km.getKeyManagers();
        }
        var tls = SSLContext.getInstance("TLS");
        tls.init(keys,trust.getTrustManagers(),null);
        return HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).sslContext(tls)
                .connectTimeout(Duration.ofSeconds(5)).cookieHandler(cookies).build();
    }

    @FunctionalInterface interface Checks { void verify() throws Exception; }

    private ProcessBuilder release(String role, KeyStore pinned, int port) throws Exception {
        var cmd = new ProcessBuilder(Path.of(System.getProperty("java.home"),"bin","java.exe").toString(),
                "-jar",Path.of("target/aavsar-0.0.1-SNAPSHOT.jar").toAbsolutePath().toString());
        var env = cmd.environment();
        env.keySet().removeIf(k -> k.matches("(?i)(PG|DB_|SPRING_|SERVER_|MANAGEMENT_|ZERNO_|AAVSAR_|FLYWAY_|LOGGING_|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS|JDK_JAVA_OPTIONS).*"));
        env.put("AAVSAR_STATE_DIR",temp.toAbsolutePath().toString());
        env.put("DB_URL",System.getenv("DB_URL"));
        env.put("DB_PASSWORD",System.getenv("DB_PASSWORD"));
        env.put("SPRING_PROFILES_ACTIVE",role);
        var props = new HashMap<String,String>();
        props.put("server.port",String.valueOf(port));
        props.put("server.servlet.session.cookie.secure","true");
        props.put("server.ssl.enabled","true");
        props.put("server.ssl.key-store",temp.resolve("server.p12").toUri().toString());
        props.put("server.ssl.key-store-password",password);
        props.put("server.ssl.key-store-type","PKCS12");
        if (role.equals("platform")) {
            props.put("server.ssl.client-auth","need");
            props.put("server.ssl.trust-store",temp.resolve("clients.p12").toUri().toString());
            props.put("server.ssl.trust-store-password",password);
            props.put("server.ssl.trust-store-type","PKCS12");
            env.put("ZERNO_OPERATOR","qa.operator");
            env.put("ZERNO_SECRET",secret);
            env.put("ZERNO_OPERATOR_CERT_SHA256",HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(pinned.getCertificate(pinned.aliases().nextElement()).getEncoded())));
        }
        env.put("SPRING_APPLICATION_JSON",json.writeValueAsString(props));
        return cmd.directory(temp.toFile()).redirectErrorStream(true);
    }

    // Start the same packaged application with just one setting changed.
    // Require the intended guard message so unrelated startup failures never count as a pass.
    private void refuse(String role, String flag, String value, String reason) throws Exception {
        var cmd = release(role, operator, 0);
        cmd.environment().put(flag, value);
        Path log = temp.resolve(flag + ".log");
        var process = cmd.redirectOutput(log.toFile()).start();
        try {
            assertTrue(process.waitFor(45, TimeUnit.SECONDS), flag);
            assertNotEquals(0, process.exitValue(), flag);
            var output = Files.readString(log);
            assertTrue(output.contains(reason), flag);
            assertFalse(output.contains("HikariPool") || output.contains("Tomcat started") ||
                    output.contains("Aavsar Application Started Successfully"), flag);
        } finally {
            if (process.isAlive()) process.destroyForcibly().waitFor();
        }
    }

    private void run(String role, KeyStore pinned, Checks checks) throws Exception {
        int port;
        try (var probe = new ServerSocket(0,1,host)) { port = probe.getLocalPort(); }
        origin = "https://127.0.0.1:" + port;
        var cmd = release(role, pinned, port);
        var log = Path.of("target/hosted-" + role + (pinned == other ? "-rotated" : "") + ".log").toAbsolutePath().toFile();
        var process = cmd.redirectOutput(log).start();
        try {
            long deadline = System.nanoTime() + Duration.ofSeconds(90).toNanos();
            while (true) {
                assertTrue(process.isAlive() && System.nanoTime() < deadline, "Startup failed, check " + log);
                try (Socket ignored = new Socket(host,port)) { break; }
                catch (ConnectException waiting) { Thread.sleep(250); }
            }
            var duplicate = new org.springframework.mock.env.MockEnvironment()
                    .withProperty("AAVSAR_STATE_DIR",temp.toAbsolutePath().toString());
            duplicate.setActiveProfiles(role);
            assertThrows(IllegalStateException.class, () -> new HostedInstanceLock(duplicate));
            checks.verify();
        } finally {
            process.destroy();
            if (!process.waitFor(10,TimeUnit.SECONDS)) process.destroyForcibly().waitFor();
        }
        var output = Files.readString(log.toPath());
        for (var marker : List.of(secret, password, ownerPassword, ownerAddress)) {
            assertFalse(output.contains(marker), "Synthetic credential or owner address in service logs");
        }
    }

    private HttpResponse<String> request(HttpClient client, String path, String body, String token, int expected)
            throws Exception {
        var req = HttpRequest.newBuilder(URI.create(origin + path)).timeout(Duration.ofSeconds(15));
        if (body != null) req.header("Content-Type",path.endsWith("/login") ? "application/x-www-form-urlencoded" : "application/json")
                .header("X-CSRF-TOKEN",token).POST(HttpRequest.BodyPublishers.ofString(body));
        var response = client.send(req.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(expected,response.statusCode(),path);
        return response;
    }

    private void cookie(HttpResponse<String> response, String policy) {
        String header = response.headers().firstValue("Set-Cookie").orElseThrow().toLowerCase(Locale.ROOT);
        assertTrue(header.contains("secure") && header.contains("httponly") && header.contains("samesite=" + policy));
        assertFalse(header.contains("domain="));
    }

    private void requireCookie(CookieManager cookies, String name) {
        assertTrue(cookies.getCookieStore().get(URI.create(origin + "/")).stream()
                .anyMatch(c -> name.equals(c.getName()) && c.getSecure() && !c.hasExpired()));
    }

    private void signInOwner(HttpClient owner) throws Exception {
        String token = json.readTree(request(owner,"/api/auth/csrf",null,null,200).body()).get("token").asString();
        var login = request(owner,"/api/auth/login",
                "username=" + ownerAddress + "&password=" + ownerPassword,token,204);
        cookie(login, "lax");
        var profile = json.readTree(request(owner,"/api/auth/me",null,null,200).body());
        assertTrue(ownerAddress.equals(profile.get("email").asString()));
    }

    private void ownerChecks() throws Exception {
        // Seed a single invitation in the verified disposable cluster, without any SMTP or preview files.
        String activation = UUID.randomUUID().toString();
        try (var db = DriverManager.getConnection(System.getenv("DB_URL"), "postgres", System.getenv("PGPASSWORD"));
             var seed = db.prepareStatement("""
                 select public.platform_invite(?, 'Restart Hall', false, sha256(convert_to(?, 'UTF8')), 'preview')
                 """)) {
            seed.setString(1, ownerAddress);
            seed.setString(2, activation);
            try (var outcome = seed.executeQuery()) {
                assertTrue(outcome.next() && outcome.getBoolean(1));
            }
        }
        try (var owner = client(null, ownerCookies)) {
            var csrf = request(owner,"/api/auth/csrf",null,null,200);
            cookie(csrf,"lax");
            String token = json.readTree(csrf.body()).get("token").asString();
            request(owner,"/api/venues",null,null,401);
            String address = json.writeValueAsString(Map.of("email",ownerAddress));
            request(owner,"/api/auth/register",json.writeValueAsString(
                    Map.of("email",ownerAddress,"business","Restart Hall")),token,503);
            request(owner,"/api/auth/forgot",address,token,503);
            request(owner,"/api/auth/send-login-code",address,token,503);
            request(owner,"/api/auth/activate",json.writeValueAsString(
                    Map.of("code",activation,"password",ownerPassword)),token,201);
            signInOwner(owner);
            recordAdvance(owner);
        }
    }

    private void operatorChecks() throws Exception {
        var cookies = operatorCookies;
        try (var missing = client(null,new CookieManager());
             var valid = client(operator,cookies);
             var wrong = client(other,cookies)) {
            assertThrows(IOException.class, () -> request(missing,"/login",null,null,200));
            request(wrong,"/login",null,null,403);
            var login = request(valid,"/login",null,null,200);
            cookie(login,"strict");
            request(valid,"/platform/businesses",null,null,302);
            var csrf = Pattern.compile("name=\"_csrf\"[^>]*value=\"([^\"]+)\"").matcher(login.body());
            assertTrue(csrf.find());
            String form = "username=qa.operator&password=";
            request(valid,"/login",form+"incorrect",csrf.group(1),302);
            request(valid,"/platform/session",null,null,302);
            request(valid,"/login",form+secret,csrf.group(1),302);
            String token = json.readTree(request(valid,"/platform/session",null,null,200).body()).get("token").asString();
            request(wrong,"/platform/session",null,null,403);
            request(valid,"/api/bookings",null,null,403);
            request(valid,"/platform/plans","""
                {"name":"Test term","months":1.5,"inr":450.25}
                """,token,400);
            String directory = "/platform/businesses";
            var row = json.readTree(request(valid,directory,null,null,200).body()).get(0);
            assertEquals("Rose Hall",row.get("business").asString());
            String approval = json.writeValueAsString(Map.of("id",row.get("id"),"requested",row.get("requested"),
                    "through",LocalDate.now().plusYears(1).toString(),"reference",""));
            request(valid,"/platform/approve",approval,token,204);
            request(valid,"/platform/approve",approval,token,409);
            var rows = json.readTree(request(valid,directory,null,null,200).body());
            assertEquals("qa.operator",rows.get(1).get("history").get(0).get("by").asString());
            var session = cookies.getCookieStore().getCookies().stream()
                    .filter(c -> c.getName().equals("ZERNOSESSION")).findFirst().orElseThrow();
            request(valid,"/logout","",token,302);
            cookies.getCookieStore().add(URI.create(origin),session);
            request(valid,"/platform/session",null,null,302);
            // Leave a genuinely authenticated operator cookie for the process restart check.
            var next = Pattern.compile("name=\"_csrf\"[^>]*value=\"([^\"]+)").matcher(
                    request(valid,"/login",null,null,200).body());
            assertTrue(next.find());
            request(valid,"/login",form+secret,next.group(1),302);
            request(valid,"/platform/session",null,null,200);
        }
    }

    private record Advance(String path, String body, String receiptId) {}
    private Advance advance;

    private void recordAdvance(HttpClient owner) throws Exception {
        String token = json.readTree(request(owner,"/api/auth/csrf",null,null,200).body()).get("token").asString();
        var customer = json.readTree(request(owner,"/api/contacts/customers","""
            {"name":"Example customer","phone":"1234567890","email":""}
            """,token,201).body()).get("id").asString();
        var enquiry = json.readTree(request(owner,"/api/contacts/enquiries","""
            {"customerId":"%s","event":"Wedding","guests":100,"start":"2027-04-12","end":"2027-04-13",
             "status":"New","source":"Walk-in","notes":"","spaces":[]}
            """.formatted(customer),token,201).body()).get("id").asString();
        String quotes = "/api/quotes/" + enquiry;
        String offer = """
            {"previous":0,"currency":"INR","items":[{"description":"Hall","quantity":2,"rate":125.30}],
             "total":200.05,"terms":"Two days","note":""}
            """;
        request(owner,quotes,offer.replace("\"quantity\":2","\"quantity\":2.5"),token,400);
        request(owner,quotes,offer,token,201);
        request(owner,quotes + "/1/accept","{}",token,204);
        var quote = json.readTree(request(owner,quotes,null,null,200).body()).get("history").get(0);
        String path = "/api/payments/" + enquiry;
        String body = """
            {"quoteId":"%s","requestId":"%s","previous":0,"amount":"100.01",
             "receivedOn":"2025-01-01","method":"Cash","reference":"Desk-1"}
            """.formatted(quote.get("id").asString(), UUID.randomUUID());
        request(owner,path,body.replace("\"previous\":0","\"previous\":0.5"),token,400);
        var receipt = json.readTree(request(owner,path,body,token,200).body());
        advance = new Advance(path,body,receipt.get("receipt_id").asString());
    }

    private void verifyReceiptAfterRestart(HttpClient owner) throws Exception {
        String token = json.readTree(request(owner,"/api/auth/csrf",null,null,200).body()).get("token").asString();
        var retry = json.readTree(request(owner,advance.path(),advance.body(),token,200).body());
        assertEquals(advance.receiptId(),retry.get("receipt_id").asString());
        var ledger = json.readTree(request(owner,advance.path(),null,null,200).body());
        assertEquals(1,ledger.get("receipts").size());
        assertEquals(new java.math.BigDecimal("100.01"),ledger.get("paid").decimalValue());
        assertEquals(new java.math.BigDecimal("100.04"),ledger.get("balance").decimalValue());
    }
}
