package com.zernotech.aavsar.monitoring;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.binder.MeterBinder;
import java.sql.SQLException;
import java.time.Duration;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
class DatabaseProbe implements HealthIndicator, MeterBinder {
    private static final Logger log = LoggerFactory.getLogger(DatabaseProbe.class);
    private static final long MAX_AGE = Duration.ofSeconds(15).toNanos();
    private final ObjectProvider<DataSource> sources;
    private volatile Long lastSuccess;

    DatabaseProbe(ObjectProvider<DataSource> sources) {
        this.sources = sources;
    }

    @Override
    public void bindTo(MeterRegistry registry) {
        registry.gauge("aavsar.database.ready", this, probe -> probe.readyAt(System.nanoTime()) ? 1 : 0);
    }

    // Sample once per instance. A burst of HTTP probes cannot exhaust the business pool.
    @Scheduled(fixedDelay = 5000)
    void sample() {
        boolean valid = false;
        try (var connection = sources.getObject().getConnection()) {
            valid = connection.isValid(2);
        } catch (SQLException | RuntimeException ignored) {
            // Driver errors can contain connection details. Report only the state change.
            valid = false;
        }
        if (valid && lastSuccess == null) log.info("Database probe up");
        if (!valid && lastSuccess != null) log.warn("Database probe down");
        lastSuccess = valid ? System.nanoTime() : null;
    }

    @Override
    public Health health() {
        // Fail closed on startup and if the worker is stuck waiting for a connection.
        return readyAt(System.nanoTime()) ? Health.up().build() : Health.down().build();
    }

    boolean readyAt(long now) {
        Long success = lastSuccess;
        return success != null && now - success < MAX_AGE;
    }
}
