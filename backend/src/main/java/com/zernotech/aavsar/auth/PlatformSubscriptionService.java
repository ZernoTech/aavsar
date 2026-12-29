package com.zernotech.aavsar.auth;

import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
@Profile("platform")
class PlatformSubscriptionService {
    private final JdbcTemplate db;
    private final JsonMapper json;

    PlatformSubscriptionService(JdbcTemplate db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    JsonNode plans() {
        return json.readTree(db.queryForObject("select public.plan_catalog()::text", String.class));
    }

    String businesses() {
        return db.queryForObject("select coalesce(json_agg(b), '[]')::text from public.platform_directory() b",String.class);
    }

    record Plan(@NotBlank @Size(max = 60) String name, int months,
                @NotNull @Positive @Digits(integer = 10, fraction = 2) BigDecimal inr,
                @Positive Integer spaces, @Positive Integer staff) {}

    void publish(Plan plan) {
        if (plan.months() != 1 && plan.months() != 12) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        requireChange(db.queryForObject("select public.publish_plan(?,?,?,?,?)", Boolean.class,
            plan.name().strip(), plan.months(), plan.inr(), plan.spaces(), plan.staff()));
    }

    void archive(UUID id) {
        requireChange(db.queryForObject("select public.archive_plan(?)", Boolean.class, id));
    }

    record Approval(@NotNull UUID id, @NotNull OffsetDateTime requested, @NotNull LocalDate through,
                    @Size(max=100) String reference) {}

    void approve(Approval input, String operator) {
        requireChange(db.queryForObject("select public.platform_approve(?,?,?,?,?)", Boolean.class,
            input.id(), input.requested(), input.through(), operator, input.reference()));
    }

    private void requireChange(Boolean changed) {
        if (!Boolean.TRUE.equals(changed)) throw new ResponseStatusException(HttpStatus.CONFLICT);
    }
}
