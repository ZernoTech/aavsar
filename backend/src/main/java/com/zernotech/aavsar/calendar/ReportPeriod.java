package com.zernotech.aavsar.calendar;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Inclusive reporting dates. Event overlap queries use an exclusive upper bound. */
record ReportPeriod(LocalDate from, LocalDate to) {
    ReportPeriod {
        if (from.getYear() < 2 || to.getYear() > 9999 || to.isBefore(from)
                || ChronoUnit.DAYS.between(from, to) >= 366) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
    }

    long days() {
        return ChronoUnit.DAYS.between(from, to) + 1;
    }

    LocalDateTime start() {
        return from.atStartOfDay();
    }

    LocalDateTime endExclusive() {
        return to.plusDays(1).atStartOfDay();
    }
}
