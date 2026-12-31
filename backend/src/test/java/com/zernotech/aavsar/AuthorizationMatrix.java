package com.zernotech.aavsar;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.*;
import org.springframework.util.AntPathMatcher;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.*;

/** Expected permissions are independent of the security configuration under test. */
final class AuthorizationMatrix {
    // Only the first fictional business's successful workspace requests are retained.
    // No login, activation code, response body, credential or real session is stored.
    private record Example(String path, String body) {}
    private final Map<String, Example> examples = new HashMap<>();
    private final Set<String> firstBusinessIds = new HashSet<>();
    private final AntPathMatcher matcher = new AntPathMatcher();
    private static final JsonMapper JSON = new JsonMapper();

    enum Group {
        HEALTH("GET /api/health"),
        PUBLIC("""
            GET /api/auth/csrf
            POST /api/auth/activate
            POST /api/auth/activate-staff
            POST /api/auth/register
            POST /api/auth/verify
            POST /api/auth/forgot
            POST /api/auth/reset
            """),
        ANONYMOUS("""
            POST /api/auth/send-login-code
            POST /api/auth/login-code
            """),
        PROFILE("GET /api/auth/me"),
        OWNER("""
            POST /api/auth/renewal
            GET /api/auth/sessions
            DELETE /api/auth/sessions/{id}
            DELETE /api/auth/sessions/others
            """),
        EMPLOYEE("""
            POST /api/employee/bookings/{id}/stage
            PUT /api/employee/tasks/{task}
            """),
        PLATFORM("""
            GET /
            GET /platform/session
            GET /platform/businesses
            POST /platform/plans
            POST /platform/plans/{id}/archive
            POST /platform/approve
            GET /platform/invitations
            POST /platform/invitations
            """),
        // All groups below require a subscribed owner. Group by the expected
        // result when another active owner uses a real reference from the first.
        LOCAL("""
            GET /api/venues
            POST /api/venues
            GET /api/contacts
            POST /api/contacts/customers
            GET /api/calendar
            GET /api/bookings
            GET /api/bookings/security
            GET /api/bookings/receipts
            GET /api/bookings/expenses
            GET /api/bookings/operating
            GET /api/bookings/reports
            POST /api/bookings/operating
            POST /api/bookings/staff
            POST /api/bookings/roles
            POST /api/bookings/items
            POST /api/bookings/suppliers
            """),
        FOREIGN_EMPTY("GET /api/bookings/{id}/expenses"),
        FOREIGN_MISSING("""
            PUT /api/venues/{venue}
            POST /api/venues/{venue}/halls
            PUT /api/venues/{venue}/halls/{hall}
            PATCH /api/venues/{venue}/halls/{hall}
            GET /api/venues/halls/{hall}/pricing
            POST /api/venues/halls/{hall}/slots
            PUT /api/venues/halls/{hall}/slots/{slot}
            POST /api/venues/halls/{hall}/slots/{slot}/packages
            PUT /api/venues/halls/{hall}/slots/{slot}/packages/{id}
            PUT /api/contacts/customers/{id}
            POST /api/contacts/enquiries
            PUT /api/contacts/enquiries/{id}
            POST /api/calendar/check
            POST /api/calendar/confirm/{enquiry}
            GET /api/quotes/{enquiry}
            POST /api/quotes/{enquiry}
            POST /api/quotes/{enquiry}/{revision}/accept
            GET /api/payments/{enquiry}
            POST /api/payments/{enquiry}
            POST /api/bookings/{id}/stage
            PUT /api/bookings/{id}/tasks/{task}/assignment
            POST /api/bookings/{id}/tasks
            PUT /api/bookings/{id}/tasks/{task}
            POST /api/bookings/{id}/reserve
            POST /api/bookings/{id}/stock/{item}/issue
            POST /api/bookings/{id}/stock/{item}/release
            POST /api/bookings/{id}/stock/{item}/return
            PUT /api/bookings/{id}/cost
            PUT /api/bookings/{id}/expenses
            """),
        FOREIGN_CONFLICT("""
            POST /api/calendar/{id}/cancel
            PUT /api/bookings/roles/{code}
            POST /api/bookings/staff/{id}/sign-out
            PUT /api/bookings/staff/{id}/role
            POST /api/bookings/staff/{id}/access
            PUT /api/bookings/staff/{id}
            PUT /api/bookings/staff/{id}/active
            POST /api/bookings/items/{item}/details
            POST /api/bookings/{booking}/stock/{item}/recover
            POST /api/bookings/items/{item}/receive
            PUT /api/bookings/operating/{id}/stop
            """);

        final List<String> routes;
        Group(String entries) { routes = entries.lines().toList(); }
    }

    static final Group[] WORKSPACE = {Group.LOCAL, Group.FOREIGN_EMPTY, Group.FOREIGN_MISSING, Group.FOREIGN_CONFLICT};

    static void checkInventory(RequestMappingHandlerMapping mvc, boolean platform) {
        var expected = new TreeSet<String>();
        for (Group group : Group.values()) {
            if (group == Group.HEALTH || (group == Group.PLATFORM) == platform) {
                for (String route : group.routes) assertTrue(expected.add(route), route);
            }
        }
        var actual = new TreeSet<String>();
        mvc.getHandlerMethods().forEach((mapping, handler) -> {
            if (!handler.getBeanType().getPackageName().startsWith("com.zernotech.aavsar")) return;
            var methods = mapping.getMethodsCondition().getMethods();
            assertFalse(methods.isEmpty(), "Explicit HTTP method required for " + mapping.getPatternValues());
            for (String path : mapping.getPatternValues()) {
                for (var method : methods) assertTrue(actual.add(method.name() + " " + path), path);
            }
        });
        assertEquals(expected, actual, "Review changes in application routes and their access rules");
    }

    void record(String method, String suffix, String body) {
        if (suffix.startsWith("/auth/")) return;
        String path = "/api" + suffix;
        String target = path.split("\\?", 2)[0];
        for (String segment : target.split("/")) {
            if (segment.matches("[a-f0-9-]{36}")) firstBusinessIds.add(segment);
        }
        var groups = suffix.startsWith("/employee/") ? new Group[]{Group.EMPLOYEE} : WORKSPACE;
        for (Group group : groups) {
            for (String route : group.routes) {
                if (route.startsWith(method + " ") && matcher.match(route.split(" ")[1], target)) {
                    examples.putIfAbsent(route, new Example(path, body));
                    return;
                }
            }
        }
        fail("Successful workspace request missing from the matrix");
    }

    void requirePositiveExamples() {
        var missing = new TreeSet<String>(Group.EMPLOYEE.routes);
        for (Group group : WORKSPACE) missing.addAll(group.routes);
        missing.removeAll(examples.keySet());
        assertTrue(missing.isEmpty(), () -> "Missing successful workspace controls " + missing);
        assertFalse(firstBusinessIds.isEmpty());
    }

    void checkSecondBusiness(String response, String customerMarker) {
        assertFalse(response.contains(customerMarker), "Foreign customer in API response");
        assertTrue(firstBusinessIds.stream().noneMatch(response::contains), "Foreign workspace ID in API response");
    }

    record Session(HttpClient client, int port, String csrf) {}

    void requireCsrf(HttpClient client, int port, Group... groups) throws Exception {
        expect(new Session(client, port, null), 403, groups);
    }

    void expect(Session session, int status, Group... groups) throws Exception {
        for (Group group : groups) {
            for (String route : group.routes) {
                String[] parts = route.split(" ");
                if (session.csrf() == null && parts[0].equals("GET")) continue;
                // The platform runs in its own process. Only filter checks there
                // and non-workspace checks use placeholders.
                Example request = examples.getOrDefault(route, new Example(
                        parts[1].replace("{revision}", "1").replaceAll("\\{\\w+}", new UUID(0, 1).toString()), "{}"));
                var builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + session.port() + request.path()))
                        .timeout(Duration.ofSeconds(10));
                if (!parts[0].equals("GET")) {
                    if (session.csrf() != null) builder.header("X-CSRF-TOKEN", session.csrf());
                    builder.header("Content-Type", "application/json")
                            .method(parts[0], HttpRequest.BodyPublishers.ofString(request.body()));
                }
                var response = session.client().send(builder.build(), HttpResponse.BodyHandlers.ofString());
                assertEquals(status, response.statusCode(), route);
                if (status == 302) {
                    assertEquals("/login", URI.create(response.headers().firstValue("Location").orElseThrow()).getPath(), route);
                } else if (status == 200) {
                    JsonNode result = JSON.readTree(response.body());
                    assertTrue(result.isArray() && result.isEmpty(), route);
                } else if (!response.body().isBlank()) {
                    var error = JSON.readTree(response.body());
                    assertTrue(error.isObject(), route);
                    assertTrue(Set.of("timestamp", "status", "error", "path").containsAll(error.propertyNames()), route);
                    assertEquals(status, error.path("status").asInt(), route);
                }
            }
        }
    }

    void anonymous(Session s) throws Exception {
        expect(s, 401, WORKSPACE);
        expect(s, 401, Group.PROFILE, Group.OWNER, Group.EMPLOYEE, Group.PLATFORM);
    }

    void owner(Session s) throws Exception {
        expect(s, 403, Group.EMPLOYEE, Group.PLATFORM, Group.ANONYMOUS);
        expect(s, 404, Group.FOREIGN_MISSING);
        expect(s, 409, Group.FOREIGN_CONFLICT);
        expect(s, 200, Group.FOREIGN_EMPTY);
    }

    void employee(Session s) throws Exception {
        expect(s, 403, WORKSPACE);
        expect(s, 403, Group.OWNER, Group.PLATFORM, Group.ANONYMOUS);
        expect(s, 409, Group.EMPLOYEE); // Both IDs belong to the other business.
    }

    void operator(Session s) throws Exception {
        expect(s, 403, WORKSPACE);
        expect(s, 403, Group.PUBLIC, Group.ANONYMOUS, Group.PROFILE, Group.OWNER, Group.EMPLOYEE);
    }

    // V22 defines exact summary fields. Reject additional fields even if null.
    enum Grant { TEAM, STOCK, COLLECTIONS, BOOKINGS, QUOTATIONS, STAGES }

    static void projection(JsonNode profile, Grant... permissions) {
        var granted = Set.of(permissions);
        assertEquals(Set.of("id","name","business_name","role_code","role_name","team","manage_stages",
                "tasks","stock","collections","bookings","quotations"), Set.copyOf(profile.propertyNames()));
        assertEquals(granted.contains(Grant.TEAM), profile.get("team").asBoolean());
        assertEquals(granted.contains(Grant.STAGES), profile.get("manage_stages").asBoolean());
        rows(profile, "tasks", true, "id","title","due","assignee","done","event","starts","ends");
        rows(profile, "stock", granted.contains(Grant.STOCK), "name","unit","usable","issued");
        rows(profile, "collections", granted.contains(Grant.COLLECTIONS), "currency","method","amount","receipts");
        rows(profile, "bookings", granted.contains(Grant.BOOKINGS),
                "id","event_name","guests","stage","blocked","starts","ends","spaces");
        rows(profile, "quotations", granted.contains(Grant.QUOTATIONS),
                "id","event_name","revision","currency","offered_total","accepted","issued");
    }

    private static void rows(JsonNode profile, String field, boolean granted, String... keys) {
        JsonNode data = profile.get(field);
        if (!granted) {
            assertTrue(data.isNull(), field);
            return;
        }
        assertTrue(data.isArray(), field);
        if (!field.equals("tasks")) assertFalse(data.isEmpty(), field);
        for (JsonNode row : data) assertEquals(Set.of(keys), Set.copyOf(row.propertyNames()), field);
    }
}
