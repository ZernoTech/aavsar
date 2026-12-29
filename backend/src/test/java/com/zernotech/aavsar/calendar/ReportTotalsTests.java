package com.zernotech.aavsar.calendar;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class ReportTotalsTests {
    @Test
    void separatesCurrenciesAndKeepsReceiptsWithoutMatchingEvents() {
        List<Map<String, Object>> events = List.of(
                Map.of("stage", "Cancelled"),
                Map.of("currency", "INR", "agreed", new BigDecimal("100.15"), "balance", new BigDecimal("10.05")),
                Map.of("currency", "INR", "agreed", new BigDecimal("200.10"), "balance", new BigDecimal("20.10")),
                Map.of("currency", "GBP", "agreed", BigDecimal.TEN, "balance", BigDecimal.ONE));
        List<Map<String, Object>> receipts = List.of(
                Map.of("currency", "USD", "amount", BigDecimal.ONE),
                Map.of("currency", "INR", "method", "Cash", "amount", new BigDecimal("0.10")),
                Map.of("currency", "INR", "method", "UPI", "amount", new BigDecimal("0.20")));
        assertEquals(List.of(
                Map.of("currency", "GBP", "agreed", BigDecimal.TEN, "balance", BigDecimal.ONE, "collected", BigDecimal.ZERO),
                Map.of("currency", "INR", "agreed", new BigDecimal("300.25"), "balance", new BigDecimal("30.15"),
                        "collected", new BigDecimal("0.30")),
                Map.of("currency", "USD", "agreed", BigDecimal.ZERO, "balance", BigDecimal.ZERO, "collected", BigDecimal.ONE)),
                BookingReportService.totals(events, receipts));
    }
}
