package com.zernotech.aavsar.quotes;

import com.zernotech.aavsar.tenancy.OwnerTenantContext;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Optional;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("runtime")
@Transactional
class PaymentService {
    private final JdbcTemplate db;
    private final OwnerTenantContext tenant;

    PaymentService(JdbcTemplate db, OwnerTenantContext tenant) {
        this.db = db;
        this.tenant = tenant;
    }

    record Payment(@NotNull UUID requestId, @NotNull UUID quoteId, @NotNull @Min(0) Integer previous,
                   @NotNull @Positive @Digits(integer = 14, fraction = 2) BigDecimal amount,
                   @NotNull LocalDate receivedOn,
                   @NotNull @Pattern(regexp = "Cash|UPI|Bank transfer|Card|Cheque|Other") String method,
                   @NotNull @Size(max = 100) String reference) {}

    private record Agreement(UUID id, BigDecimal total, String status) {}
    private record LastReceipt(int sequence, BigDecimal balance) {}

    private Agreement agreement(Principal principal, UUID enquiry, boolean lock) {
        tenant.bind(principal);
        var rows = db.query("""
            select q.id,q.offered_total,e.status from quotations q
            join enquiries e on e.id=q.enquiry_id
            where q.enquiry_id=? and q.accepted_at is not null
            """ + (lock ? " for update of e,q" : ""),
            (row, index) -> new Agreement(row.getObject("id", UUID.class),
                row.getBigDecimal("offered_total"), row.getString("status")), enquiry);
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return rows.getFirst();
    }

    public Map<String, Object> ledger(Principal principal, UUID enquiry) {
        var quote = agreement(principal, enquiry, false);
        var receipts = db.queryForList("""
            select receipt_id,sequence_no,received_on::text,recorded_at,method,reference,amount,balance_after
            from payments where quote_id=? order by sequence_no desc
            """, quote.id());
        var total = quote.total();
        var balance = receipts.isEmpty() ? total : (BigDecimal) receipts.getFirst().get("balance_after");
        return Map.of("receipts", receipts, "balance", balance, "paid", total.subtract(balance));
    }

    private Optional<UUID> existingReceipt(Payment payment, String reference) {
        var rows = db.queryForList("""
            select receipt_id,quote_id=? and amount=? and received_on=? and method=? and reference=?
                and sequence_no - 1 = ? as identical
            from payments where request_id=?
            """, payment.quoteId(), payment.amount(), payment.receivedOn(), payment.method(),
                reference, payment.previous(), payment.requestId());
        if (rows.isEmpty()) return Optional.empty();
        if (!Boolean.TRUE.equals(rows.getFirst().get("identical"))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        return Optional.of((UUID) rows.getFirst().get("receipt_id"));
    }

    private LastReceipt lastReceipt(Agreement quote) {
        var rows = db.query("""
            select sequence_no,balance_after from payments where quote_id=? order by sequence_no desc limit 1
            """, (row, index) -> new LastReceipt(row.getInt("sequence_no"), row.getBigDecimal("balance_after")),
            quote.id());
        return rows.isEmpty() ? new LastReceipt(0, quote.total()) : rows.getFirst();
    }

    public Map<String, Object> recordPayment(Principal principal, UUID enquiry, Payment payment) {
        // Serialize writers before checking for retries or reading the outstanding balance.
        var quote = agreement(principal, enquiry, true);
        if (!payment.quoteId().equals(quote.id())) throw new ResponseStatusException(HttpStatus.CONFLICT);
        String reference = payment.reference().strip();
        var existing = existingReceipt(payment, reference);
        if (existing.isPresent()) return Map.of("receipt_id", existing.get());

        if ("Closed".equals(quote.status())) throw new ResponseStatusException(HttpStatus.CONFLICT);
        var last = lastReceipt(quote);
        if (last.sequence() != payment.previous()) throw new ResponseStatusException(HttpStatus.CONFLICT);
        if (payment.amount().compareTo(last.balance()) > 0
                || payment.receivedOn().isAfter(LocalDate.now(ZoneId.of("Asia/Kolkata")))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        UUID receipt = db.queryForObject("""
            insert into payments(quote_id,request_id,sequence_no,received_on,method,reference,amount,balance_after)
            values(?,?,?,?,?,?,?,?) returning receipt_id
            """, UUID.class, quote.id(), payment.requestId(), last.sequence() + 1, payment.receivedOn(),
                payment.method(), reference, payment.amount(), last.balance().subtract(payment.amount()));
        return Map.of("receipt_id", receipt);
    }
}
