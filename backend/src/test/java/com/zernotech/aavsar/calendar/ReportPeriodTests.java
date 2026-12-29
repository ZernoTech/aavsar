package com.zernotech.aavsar.calendar;

import static org.junit.jupiter.api.Assertions.*;

import java.time.LocalDate;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class ReportPeriodTests {
    @Test
    void singleDayEndsAtTheFollowingMidnight() {
        var day = LocalDate.of(2027, 4, 30);
        var period = new ReportPeriod(day, day);
        assertEquals(1, period.days());
        assertEquals(day.atStartOfDay(), period.start());
        assertEquals(LocalDate.of(2027, 5, 1).atStartOfDay(), period.endExclusive());
    }

    @Test
    void includesAnEntireLeapYearButRejectsLongerOrReversedPeriods() {
        var start = LocalDate.of(2028, 1, 1);
        assertEquals(366, new ReportPeriod(start, start.plusDays(365)).days());
        for (var end : new LocalDate[]{start.plusDays(366), start.minusDays(1)}) {
            var ex = assertThrows(ResponseStatusException.class, () -> new ReportPeriod(start, end));
            assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        }
    }
}
