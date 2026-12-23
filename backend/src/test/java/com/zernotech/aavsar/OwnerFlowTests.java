package com.zernotech.aavsar;

import java.net.*;
import java.net.http.*;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@EnabledIfEnvironmentVariable(named="AAVSAR_TEST_FIXTURES", matches="true")
class OwnerFlowTests {
    @Value("${local.server.port}") int port;
    HttpClient client = HttpClient.newBuilder().cookieHandler(new CookieManager()).build();
    JsonMapper json = new JsonMapper();

    HttpResponse<String> call(String path, String body, int status) throws Exception {
        var req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/auth/" + path));
        if (body != null) {
            var token = json.readTree(call("csrf", null, 200).body()).get("token").asString();
            req.header("X-CSRF-TOKEN", token).header("Content-Type",
                    path.equals("login") ? "application/x-www-form-urlencoded" : "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body));
        }
        var response = client.send(req.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(status, response.statusCode(), path);
        return response;
    }

    @Test
    void onboarding() throws Exception {
        var admin = new JdbcTemplate(new DriverManagerDataSource(System.getenv("DB_URL"),
                System.getenv("PGUSER"), System.getenv("PGPASSWORD")));
        call("me", null, 401);
        for (String source : new String[]{"SELF", "ADMIN"}) {
            String email = UUID.randomUUID() + "@example.test";
            String password = UUID.randomUUID().toString();
            String registration = "{\"email\":\"" + email + "\",\"business\":\"Garden Hall\"}";
            if (source.equals("SELF")) {
                call("register", registration, 202);
                call("register", registration, 202);
            } else {
                admin.update("insert into owner_requests(email,business,source) values (?, 'Garden Hall','ADMIN')", email);
            }
            String code = UUID.randomUUID().toString();
            String login = "username=" + email + "&password=" + password;
            call("login", login, 401);
            String activation = "{\"code\":\"" + code + "\",\"password\":\"" + password + "\"}";
            assertEquals(1, admin.update("""
                update owner_requests set code_digest=sha256(convert_to(?, 'UTF8')),
                expires_at=now()-interval '1 hour' where email=? and source=?
                """, code, email, source));
            call("activate", activation, 400);
            admin.update("update owner_requests set expires_at=now()+interval '1 hour' where email=?", email);
            call("activate", activation, 201);
            call("activate", activation, 400);
            call("login", login + "wrong", 401);
            call("login", login, 204);
            var me = json.readTree(call("me", null, 200).body());
            assertEquals("OWNER", me.get("role_code").asString());
            assertEquals(email, me.get("email").asString());
            assertTrue(me.get("trial_active").asBoolean());
            assertTrue(admin.queryForObject("select trial_ends_at-trial_started_at=interval '720 hours' from tenants where id=?",
                    Boolean.class, UUID.fromString(me.get("id").asString())));
            call("logout", "", 204);
            call("me", null, 401);
        }
    }
}
