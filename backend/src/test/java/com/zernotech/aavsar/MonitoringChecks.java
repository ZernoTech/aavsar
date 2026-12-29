package com.zernotech.aavsar;

import static org.junit.jupiter.api.Assertions.*;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import tools.jackson.databind.json.JsonMapper;

final class MonitoringChecks {
    static HttpResponse<String> get(HttpClient client, int port, String path, String token) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/actuator/" + path));
        if (token != null) request.header("Authorization", "Bearer " + token);
        return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    static void verifyProbes(HttpClient client, int port) throws Exception {
        var mapper = new JsonMapper();
        for (String probe : new String[]{"liveness", "readiness"}) {
            var response = get(client, port, "health/" + probe, null);
            assertEquals(200, response.statusCode(), probe);
            assertEquals(mapper.readTree("{\"status\":\"UP\"}"), mapper.readTree(response.body()));
            assertTrue(response.headers().allValues("Set-Cookie").isEmpty());
        }
        for (String path : new String[]{"health", "env", "metrics", "prometheus"}) {
            assertEquals(403, get(client, port, path, null).statusCode(), path);
        }
        assertEquals(403, get(client, port, "prometheus", "wrong").statusCode());
    }
}
