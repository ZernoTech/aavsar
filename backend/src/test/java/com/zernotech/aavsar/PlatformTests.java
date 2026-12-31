package com.zernotech.aavsar;

import java.net.*;
import java.net.http.*;
import java.time.LocalDate;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties={"ZERNO_MAIL_MODE=preview","server.address=127.0.0.1","LOCALAPPDATA=target/test-preview/${random.uuid}",
                "AAVSAR_METRICS_TOKEN="})
@EnabledIfEnvironmentVariable(named="AAVSAR_PLATFORM_FIXTURES", matches="true")
class PlatformTests {
    @Value("${local.server.port}") int port;
    HttpClient client=HttpClient.newBuilder().cookieHandler(new CookieManager()).build();
    JsonMapper json=new JsonMapper();

    @Test
    void everyControllerHasAnAccessRule(
            @org.springframework.beans.factory.annotation.Autowired
            @org.springframework.beans.factory.annotation.Qualifier("requestMappingHandlerMapping")
            org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping mappings) {
        AuthorizationMatrix.checkInventory(mappings, true);
    }

    @Test void platformProbes() throws Exception {
        MonitoringChecks.verifyProbes(client, port);
        assertEquals(403, MonitoringChecks.get(client, port, "prometheus", "a".repeat(40)).statusCode());
    }

    String send(String path,String body,String token,int expected) throws Exception {
        var req=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+path));
        if (token != null) req.header("X-CSRF-TOKEN", token);
        if(body!=null) req.header("Content-Type",path.equals("/login")?"application/x-www-form-urlencoded":"application/json")
            .POST(HttpRequest.BodyPublishers.ofString(body));
        var response=client.send(req.build(),HttpResponse.BodyHandlers.ofString());
        assertEquals(expected,response.statusCode(),path);
        return response.body();
    }

    @Test void repeatedFailuresAreThrottled() throws Exception {
        var csrf=Pattern.compile("name=\"_csrf\"[^>]*value=\"([^\"]+)\"").matcher(send("/login",null,null,200));
        assertTrue(csrf.find());
        String body = "username=test-operator&password=wrong";
        for (int i = 0; i < 5; i++) send("/login",body,csrf.group(1),302);
        assertTrue(send("/login",body,csrf.group(1),429).contains("Too many"));
    }

    @Test void fractionalPlanDurationsAndCapacitiesAreRejected() throws Exception {
        var csrf = Pattern.compile("name=\"_csrf\"[^>]*value=\"([^\"]+)").matcher(send("/login",null,null,200));
        assertTrue(csrf.find());
        send("/login","username=zerno&password="+URLEncoder.encode(System.getenv("ZERNO_SECRET"),"UTF-8"),csrf.group(1),302);
        var initial = json.readTree(send("/platform/session",null,null,200));
        String token = initial.get("token").asString();
        String name = "Test-" + java.util.UUID.randomUUID();
        String plan = """
            {"name":"%s","months":1,"inr":450.25,"spaces":3,"staff":5}
            """.formatted(name);
        try {
            for (String value : java.util.List.of("0","-1","450.255","10000000000.00")) {
                send("/platform/plans", plan.replace("450.25",value), token, 400);
            }
            for (String invalid : new String[]{plan.replace(":1,", ":1.5,"), plan.replace(":3,", ":3.5,"),
                    plan.replace(":5}", ":5.5}")}) {
                send("/platform/plans", invalid, token, 400);
            }
            assertEquals(initial.get("plans"),json.readTree(send("/platform/session",null,null,200)).get("plans"));
        } finally {
            // A regression must not change which plans are offered to subsequent fixture owners.
            for (var row : json.readTree(send("/platform/session",null,null,200)).get("plans")) {
                if (name.equals(row.get("name").asString())) {
                    send("/platform/plans/"+row.get("id").asString()+"/archive","{}",token,204);
                }
            }
            send("/logout","",token,302);
        }
    }

    @Test void approveOnce() throws Exception {
        var matrix = new AuthorizationMatrix();
        send("/platform/invitations",null,null,302);
        send("/platform/businesses",null,null,302);
        var csrf=Pattern.compile("name=\"_csrf\"[^>]*value=\"([^\"]+)").matcher(send("/login",null,null,200));
        assertTrue(csrf.find());
        matrix.expect(new AuthorizationMatrix.Session(client, port, csrf.group(1)), 302, AuthorizationMatrix.Group.PLATFORM);
        send("/login","username=zerno&password=incorrect",null,403);
        send("/login","username=zerno&password="+URLEncoder.encode(System.getenv("ZERNO_SECRET"),"UTF-8"),csrf.group(1),302);
        var token=json.readTree(send("/platform/session",null,null,200)).get("token").asString();
        var landing = client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/")).build(),
                HttpResponse.BodyHandlers.discarding());
        assertEquals(302, landing.statusCode());
        assertEquals("/platform.html", URI.create(landing.headers().firstValue("Location").orElseThrow()).getPath());
        matrix.operator(new AuthorizationMatrix.Session(client, port, token));
        matrix.requireCsrf(client, port, AuthorizationMatrix.Group.PLATFORM);
        send("/logout","",null,403);
        send("/logout","",csrf.group(1),403);
        send("/platform/session",null,null,200);
        send("/actuator/prometheus",null,null,403);
        String invites="/platform/invitations";
        String invite="{\"email\":\"demo@example.test\",\"business\":\"Demo Hall\",\"existing\":false,\"mode\":\"preview\"}";
        send(invites,invite.replace("preview","smtp"),token,409);
        send(invites,invite,"bad",403);
        send(invites,invite.replace(".test",".com"),token,400);
        send(invites,invite,token,204);
        send(invites,invite,token,409);
        send(invites,invite.replace("false","true"),token,409);
        String pending=send(invites,null,null,200);
        assertTrue(pending.contains("Demo Hall") && pending.contains("preview"));
        assertFalse(pending.contains("code_digest"));
        var envelope = json.readTree(pending);
        assertEquals(java.util.Set.of("mode", "requests"), java.util.Set.copyOf(envelope.propertyNames()));
        assertEquals(1, envelope.get("requests").size());
        assertEquals(java.util.Set.of("email","business","source","issued_at","expires_at","delivery"),
                java.util.Set.copyOf(envelope.get("requests").get(0).propertyNames()));
        assertTrue(send("/platform.html",null,null,200).contains("Approve renewal"));
        send("/api/bookings",null,null,403);
        String plan="{\"name\":\"Venue\",\"months\":1,\"inr\":999}";
        send("/platform/plans",plan.replace("\"months\":1","\"months\":3"),token,400);
        send("/platform/plans",plan,token,204);
        send("/platform/plans",plan,token,409);
        send("/platform/plans",plan.replace("999","-1"),token,400);
        String id=json.readTree(send("/platform/session",null,null,200)).get("plans").get(0).get("id").asString();
        send("/platform/plans/"+id+"/archive","{}",token,204);
        send("/platform/plans/"+id+"/archive","{}",token,409);
        assertTrue(json.readTree(send("/platform/session",null,null,200)).get("plans").isEmpty());
        var row=json.readTree(send("/platform/businesses",null,null,200)).get(0);
        assertEquals("Rose Hall",row.get("business").asString());
        String body=json.writeValueAsString(java.util.Map.of("id",row.get("id"),"requested",row.get("requested"),
            "through",LocalDate.now().plusYears(1).toString(),"reference","  Desk-1  ",
            "approved_by","untrusted","number","client-number","plan","client-plan"));
        send("/platform/approve",body,"bad",403);
        // Two tabs submit the same pending renewal. Only the first may consume it.
        var approval = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/platform/approve"))
            .timeout(java.time.Duration.ofSeconds(15))
            .header("X-CSRF-TOKEN",token).header("Content-Type","application/json")
            .POST(HttpRequest.BodyPublishers.ofString(body)).build();
        var first = client.sendAsync(approval,HttpResponse.BodyHandlers.discarding());
        var second = client.sendAsync(approval,HttpResponse.BodyHandlers.discarding());
        assertEquals(java.util.List.of(204,409),java.util.stream.Stream.of(first,second)
            .map(result -> result.join().statusCode()).sorted().toList());
        send("/platform/approve",body,token,409);
        var all=json.readTree(send("/platform/businesses",null,null,200));
        assertEquals(2, all.size());
        for (var company : all) {
            assertEquals(java.util.Set.of("id","business","status","trial_end","paid_end","grace_end","requested",
                    "history","current_plan","requested_plan","proposed_end"), java.util.Set.copyOf(company.propertyNames()));
            for (var renewal : company.get("history")) {
                assertEquals(java.util.Set.of("at","until","by","number","reference","plan"),
                        java.util.Set.copyOf(renewal.propertyNames()));
            }
        }
        assertTrue(all.get(0).get("requested").isNull());
        assertEquals("Active",all.get(1).get("status").asString());
        assertEquals(1,all.get(1).get("history").size());
        var entry = all.get(1).get("history").get(0);
        assertTrue(entry.get("number").asString().matches("RH-[0-9]{8}-0001"));
        assertEquals("zerno",entry.get("by").asString());
        assertEquals("Desk-1",entry.get("reference").asString());
        assertEquals(row.get("requested_plan"),entry.get("plan"));
        assertEquals(0,all.get(0).get("history").size());
        send("/logout","",token,302);
        send("/platform/session",null,null,302);
        send("/platform/businesses",null,null,302);
    }
}
