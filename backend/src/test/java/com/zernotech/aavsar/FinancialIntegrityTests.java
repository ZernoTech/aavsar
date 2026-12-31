package com.zernotech.aavsar;

import java.math.BigDecimal;
import java.net.CookieManager;
import java.net.URI;
import java.net.http.*;
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

/** A separate, disposable trial business per test. No payment gateway or external mail. */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties="server.address=127.0.0.1")
@EnabledIfEnvironmentVariable(named="AAVSAR_TEST_FIXTURES", matches="true")
class FinancialIntegrityTests {
    @Value("${local.server.port}") int port;
    private final HttpClient browser = HttpClient.newBuilder().cookieHandler(new CookieManager()).build();
    private final JsonMapper json = new JsonMapper();
    private JdbcTemplate db;
    private UUID tenant;
    private String quotes, payments, token, email, customer;

    private static final String OFFER = """
        {"previous":0,"currency":"INR","items":[{"description":"Rent","quantity":2,"rate":125.30}],
         "total":200.05,"terms":"Two days","note":"Negotiated"}
        """;

    @BeforeEach void openTrial() throws Exception {
        int pg = Integer.parseInt(System.getenv("PGPORT"));
        assertTrue(pg > 1024 && pg != 5432);
        String url = "jdbc:postgresql://127.0.0.1:" + pg + "/aavsar_db";
        assertTrue(url.equals(System.getenv("DB_URL")));
        db = new JdbcTemplate(new DriverManagerDataSource(url, "postgres", System.getenv("PGPASSWORD")));
        Path data = Path.of(db.queryForObject("""
            select current_setting('data_directory') from pg_roles where rolname='aavsar_test_reader'
            """, String.class)).toRealPath();
        assertEquals(Path.of("target").toRealPath(), data.getParent().getParent());
        assertTrue(data.getParent().getFileName().toString().matches("qa-[a-f0-9]{32}"));
        assertEquals("data", data.getFileName().toString());

        email = UUID.randomUUID() + "@example.test";
        String code = UUID.randomUUID().toString(), pass = UUID.randomUUID().toString();
        assertTrue(db.queryForObject("""
            select public.platform_invite(?, 'Ledger Hall', false, sha256(convert_to(?, 'UTF8')), 'preview')
            """, Boolean.class, email, code));
        token = get("/auth/csrf").get("token").asString();
        post("/auth/activate", json.writeValueAsString(Map.of("code",code,"password",pass)), 201);
        send("/auth/login", "username=" + email + "&password=" + pass, "application/x-www-form-urlencoded", 204);
        token = get("/auth/csrf").get("token").asString();
        var me = get("/auth/me");
        assertTrue(me.get("trial_active").asBoolean());
        tenant = UUID.fromString(me.get("id").asString());
        customer = post("/contacts/customers", """
            {"name":"Sample customer","phone":"1234567890","email":""}
            """, 201).get("id").asString();
        String enquiry = enquiry();
        quotes = "/quotes/" + enquiry;
        payments = "/payments/" + enquiry;
    }

    @AfterEach void close() { browser.close(); }

    private String enquiry() throws Exception {
        return post("/contacts/enquiries", """
            {"customerId":"%s","event":"Wedding","guests":100,"start":"2027-04-12","end":"2027-04-13",
             "status":"New","source":"Walk-in","notes":"","spaces":[]}
            """.formatted(customer), 201).get("id").asString();
    }

    private JsonNode send(String path, String body, String type, int status) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api" + path))
            .timeout(Duration.ofSeconds(15));
        if (body != null) request.header("X-CSRF-TOKEN",token).header("Content-Type", type)
            .POST(HttpRequest.BodyPublishers.ofString(body));
        var result = browser.send(request.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(status, result.statusCode(), path);
        return status >= 400 || result.body().isBlank() ? null : json.readTree(result.body());
    }

    private JsonNode get(String path) throws Exception { return send(path, null, null, 200); }
    private JsonNode post(String path, String body, int status) throws Exception {
        return send(path, body, "application/json", status);
    }

    private String accept(String path, String offer) throws Exception {
        post(path, offer, 201);
        post(path + "/1/accept", "{}", 204);
        var saved = get(path).get("history").get(0);
        assertFalse(saved.get("accepted_at").isNull());
        return saved.get("id").asString();
    }

    private String receipt(String quote, int previous, String amount, String reference) {
        return """
            {"quoteId":"%s","requestId":"%s","previous":%d,"amount":%s,
             "receivedOn":"2025-01-01","method":"Cash","reference":"%s"}
            """.formatted(quote, UUID.randomUUID(), previous, amount, reference);
    }

    @Test void fractionalItemCountsMustNotBeRoundedOrTruncated() throws Exception {
        var before = TenantState.capture(db, tenant);
        for (String value : List.of("2.5","2.0","\"2.5\"")) {
            post(quotes, OFFER.replace("\"quantity\":2","\"quantity\":" + value), 400);
        }
        before.assertUnchanged(db);
    }

    @Test void fractionalReceiptCountsMustNotSelectAnEarlierSequence() throws Exception {
        String quote = accept(quotes, OFFER);
        var before = TenantState.capture(db, tenant);
        post(payments, receipt(quote,0,"1.00","part").replace("\"previous\":0","\"previous\":0.5"), 400);
        before.assertUnchanged(db);
    }

    @Test void invalidQuotesCannotAlterNegotiationOrTotals() throws Exception {
        var before = TenantState.capture(db, tenant);
        for (String quantity : List.of("-1","0","1000001","2147483648")) {
            post(quotes, OFFER.replace("\"quantity\":2","\"quantity\":" + quantity), 400);
        }
        for (String rate : List.of("-0.01","1.001","10000000000.00")) {
            post(quotes, OFFER.replace("125.30",rate), 400);
        }
        for (String total : List.of("-0.01","0.001","100000000000000.00","null")) {
            post(quotes, OFFER.replace("200.05",total), 400);
        }
        post(quotes, OFFER.replace("INR","ZZZ"), 400);
        post(quotes, OFFER.replace("\"quantity\":2","\"quantity\":1000000")
                .replace("125.30","9999999999.99"), 400);
        post(quotes, OFFER.replace("\"previous\":0","\"previous\":1"), 409);
        before.assertUnchanged(db);
        post(quotes, OFFER, 201);
        var revision = get(quotes).get("history").get(0);
        money("250.60", revision.get("standard_total"));
        money("200.05", revision.get("offered_total"));
        assertTrue(revision.get("accepted_at").isNull());
        var issued = TenantState.capture(db, tenant);
        post(payments, receipt(revision.get("id").asString(),0,"10","draft"), 404);
        issued.assertUnchanged(db);
    }

    @Test void rejectedReceiptsAndUnsupportedUploadsHaveNoSideEffects() throws Exception {
        String quote = accept(quotes, OFFER);
        var before = TenantState.capture(db, tenant);
        String valid = receipt(quote,0,"0.01","First");
        for (String value : List.of("-1","0","0.001","200.06","100000000000000.00","null","\"wrong\"")) {
            post(payments, valid.replace("0.01",value), 400);
        }
        post(payments, valid.replace("Cash","Unlisted"), 400);
        post(payments, valid.replace("First","A".repeat(101)), 400);
        post(payments, valid.replace("2025-01-01","2025-02-30"), 400);
        post(payments, valid.replace("2025-01-01","2999-01-01"), 400);
        post(payments, valid.replace("\"previous\":0","\"previous\":-1"), 400);
        post(payments, valid.replace("\"previous\":0","\"previous\":1"), 409);
        post(payments, valid.replace(quote,UUID.randomUUID().toString()), 409);
        String multipart = "--fixture\r\nContent-Disposition: form-data; name=\"file\"; filename=\"sample.txt\"\r\n"
                + "Content-Type: text/plain\r\n\r\nsample\r\n--fixture--\r\n";
        send(payments, multipart, "multipart/form-data; boundary=fixture", 415);
        send(quotes, multipart, "multipart/form-data; boundary=fixture", 415);
        before.assertUnchanged(db);
        post(payments, valid, 200);
        var recorded = TenantState.capture(db, tenant);
        post(payments, receipt(quote,1,"0.01","  fIRst  "), 409);
        post(payments, receipt(quote,1,"200.05","Too much"), 400);
        post(payments, valid.replace("Cash","UPI"), 409);
        post(payments, valid.replace("2025-01-01","2025-01-02"), 409);
        recorded.assertUnchanged(db);
        var ledger = get(payments);
        money("0.01", ledger.get("paid"));
        money("200.04", ledger.get("balance"));
    }

    private static void money(String expected, JsonNode actual) {
        assertTrue(actual.isNumber());
        assertEquals(new BigDecimal(expected).setScale(2), new BigDecimal(actual.toString()).setScale(2));
    }

    @Test void independentLedgerReconcilesAdvancesInstalmentsAndSettlement() throws Exception {
        var account = get("/auth/me");
        String quote = accept(quotes, OFFER);
        List<String> amounts = List.of("0.01","100.03","100.01");
        List<String> balances = List.of("200.04","100.01","0.00");
        var ids = new ArrayList<UUID>();
        for (int i=0; i<amounts.size(); i++) {
            String body = receipt(quote,i,amounts.get(i),"Ref-" + i);
            var saved = post(payments,body,200);
            assertEquals(saved,post(payments,body,200));
            ids.add(UUID.fromString(saved.get("receipt_id").asString()));
            var ledger = get(payments);
            assertEquals(i+1, ledger.get("receipts").size());
            money(balances.get(i), ledger.get("balance"));
            money(balances.get(i), ledger.get("receipts").get(0).get("balance_after"));
            money(new BigDecimal("200.05").subtract(new BigDecimal(balances.get(i))).toPlainString(), ledger.get("paid"));
        }
        assertEquals(3, new HashSet<>(ids).size());
        var settled = TenantState.capture(db, tenant);
        post(payments, receipt(quote,3,"0.01","Excess"),400);
        post(quotes + "/1/accept", "{}",409);
        settled.assertUnchanged(db);

        // Recompute each running balance directly from persisted amounts, independent of the ledger endpoint.
        var rows = db.queryForList("""
            select p.receipt_id,p.sequence_no,p.amount,p.balance_after,
                   q.offered_total-sum(p.amount) over(order by p.sequence_no) as expected_balance,
                   p.recorded_by=(select account_id from public.owner_login(?)) as owner
            from payments p join quotations q on (q.tenant_id,q.id)=(p.tenant_id,p.quote_id)
            where p.tenant_id=? and p.quote_id=? order by p.sequence_no
            """,email,tenant,UUID.fromString(quote));
        assertEquals(3,rows.size());
        for (int i=0; i<rows.size(); i++) {
            var row = rows.get(i);
            assertEquals(i+1,row.get("sequence_no"));
            assertEquals(ids.get(i),row.get("receipt_id"));
            assertEquals(new BigDecimal(amounts.get(i)),row.get("amount"));
            assertEquals(new BigDecimal(balances.get(i)),row.get("balance_after"));
            assertEquals(row.get("expected_balance"),row.get("balance_after"));
            assertEquals(true,row.get("owner"));
        }

        // A separate currency and a separate receipt date must never inflate the INR total.
        String other = enquiry();
        String usd = accept("/quotes/" + other, OFFER.replace("INR","USD"));
        post("/payments/" + other, receipt(usd,0,"15.50","Other"),200);
        post("/payments/" + other, receipt(usd,1,"0.10","Next day").replace("2025-01-01","2025-01-02"),200);
        var report = get("/bookings/reports?from=2025-01-01&to=2025-01-01");
        assertEquals(2,report.get("collections").size());
        assertEquals(2,report.get("totals").size());
        for (int i=0; i<2; i++) {
            String currency = i==0 ? "INR" : "USD", collected = i==0 ? "200.05" : "15.50";
            var total = report.get("totals").get(i);
            var method = report.get("collections").get(i);
            assertEquals(currency,total.get("currency").asString());
            assertEquals(currency,method.get("currency").asString());
            assertEquals("Cash",method.get("method").asString());
            assertEquals(i==0 ? 3 : 1,method.get("receipts").asInt());
            money(collected,method.get("amount"));
            money(collected,total.get("collected"));
            money("0.00",total.get("agreed"));
        }
        var next = get("/bookings/reports?from=2025-01-02&to=2025-01-02").get("totals");
        assertEquals(1,next.size());
        assertEquals("USD",next.get(0).get("currency").asString());
        money("0.10",next.get(0).get("collected"));
        var after = get("/auth/me");
        for (String key : List.of("trial_ends_at","subscription_status","renewal_requested_at","current_plan","renewals")) {
            assertTrue(account.has(key),key);
            assertEquals(account.get(key), after.get(key), key);
        }
    }

    @Test void ownershipApprovalAndReceiptMetadataComeFromTheServer() throws Exception {
        String unrelated = UUID.randomUUID().toString();
        String proposed = """
            {"tenant_id":"%s","standard_total":1,"revision":9,"accepted_at":"2025-01-01",
             "recorded_by":"%s",
            """.formatted(unrelated,unrelated) + OFFER.strip().substring(1);
        post(quotes, proposed, 201);
        var saved = get(quotes).get("history").get(0);
        assertEquals(1,saved.get("revision").asInt());
        money("250.60",saved.get("standard_total"));
        assertTrue(saved.get("accepted_at").isNull());
        post(quotes + "/1/accept","{}",204);
        String quote = saved.get("id").asString();
        String payment = """
            {"tenant_id":"%s","recorded_by":"%s","receipt_id":"%s","sequence_no":7,
             "currency":"USD","balance_after":0,"paid":200.05,"approved":true,
            """.formatted(unrelated,unrelated,unrelated) + receipt(quote,0,"20.05","desk").strip().substring(1);
        var response = post(payments,payment,200);
        UUID id = UUID.fromString(response.get("receipt_id").asString());
        assertNotEquals(UUID.fromString(unrelated),id);
        assertTrue(db.queryForObject("""
            select count(*)=1 from payments where tenant_id=? and quote_id=? and receipt_id=?
              and sequence_no=1 and amount=20.05 and balance_after=180.00
              and recorded_by=(select account_id from public.owner_login(?))
            """, Boolean.class, tenant, UUID.fromString(quote), id, email));
        var ledger = get(payments);
        assertEquals(1,ledger.get("receipts").size());
        money("180.00",ledger.get("balance"));
        money("20.05",ledger.get("paid"));
        assertEquals("INR",get(quotes).get("history").get(0).get("currency").asString());
    }
}
