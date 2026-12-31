package com.zernotech.aavsar.quotes;

import static org.junit.jupiter.api.Assertions.*;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class QuoteServiceTests {
    private final UUID slot = UUID.randomUUID();
    private final UUID rental = UUID.randomUUID();
    private final QuoteService.Product base =
        new QuoteService.Product(slot, slot, "INR", new BigDecimal("5000.00"), "Evening", true);
    private final QuoteService.Product pack =
        new QuoteService.Product(rental, slot, "INR", new BigDecimal("7500.50"), "Gold", true);

    private QuoteService.Offer offer(QuoteService.Item... items) {
        return new QuoteService.Offer(0, "INR", List.of(items), new BigDecimal("9000"), "", "");
    }

    @Test
    void catalogueAndCustomRatesAreIndependentOfNegotiatedTotal() {
        var quote = offer(new QuoteService.Item(slot, "Evening", 2, new BigDecimal("5000")),
            new QuoteService.Item(null, "Chairs", 10, new BigDecimal("10.25")));
        assertEquals(new BigDecimal("10102.50"), QuoteService.standardTotal(quote, List.of(base)));
    }

    @Test
    void cannotChargeBothBaseRateAndPackageForOneSlot() {
        var quote = offer(new QuoteService.Item(slot, "Evening", 1, base.rate()),
            new QuoteService.Item(rental, "Gold", 1, pack.rate()));
        var ex = assertThrows(ResponseStatusException.class,
            () -> QuoteService.standardTotal(quote, List.of(base, pack)));
        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
    }

    @Test
    void standardTotalAllowsTheLastPaisaButRejectsOneMore() {
        var line = new QuoteService.Item(null, "Equipment", 10000, new BigDecimal("9999999999.99"));
        var atLimit = offer(line, new QuoteService.Item(null, "Setup", 1, new BigDecimal("99.99")));
        assertEquals(new BigDecimal("99999999999999.99"), QuoteService.standardTotal(atLimit, List.of()));
        var aboveLimit = offer(line, new QuoteService.Item(null, "Setup", 1, new BigDecimal("100.00")));
        var ex = assertThrows(ResponseStatusException.class, () -> QuoteService.standardTotal(aboveLimit, List.of()));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void rejectsTotalsThatExceedDatabasePrecision() {
        var quote = offer(new QuoteService.Item(null, "Equipment", 1000000, new BigDecimal("100000000")));
        var ex = assertThrows(ResponseStatusException.class, () -> QuoteService.standardTotal(quote, List.of()));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }
}
