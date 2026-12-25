package com.zernotech.aavsar.quotes;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Profile("runtime")
@RequestMapping("/api/payments/{enquiry}")
@Transactional
public class PaymentController {
    private final JdbcTemplate db;
    PaymentController(JdbcTemplate db) { this.db = db; }

    record Payment(@NotNull UUID requestId, @NotNull UUID quoteId, @NotNull @Min(0) Integer previous,
                   @NotNull @Positive @Digits(integer=14,fraction=2) BigDecimal amount,
                   @NotNull LocalDate receivedOn,
                   @NotNull @Pattern(regexp="Cash|UPI|Bank transfer|Card|Cheque|Other") String method,
                   @NotNull @Size(max=100) String reference) {}

    private Map<String,Object> agreement(Principal principal, UUID enquiry, boolean lock) {
        String[] parts = principal.getName().split(":");
        db.queryForMap("select set_config('aavsar.user_id',?,true),set_config('aavsar.tenant_id',?,true)",
                parts[0],parts[1]);
        var rows = db.queryForList("""
            select q.id,q.offered_total,q.currency,e.status from quotations q
            join enquiries e on e.id=q.enquiry_id
            where q.enquiry_id=? and q.accepted_at is not null
            """ + (lock ? " for update of e,q" : ""), enquiry);
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return rows.getFirst();
    }

    @GetMapping
    public Map<String,Object> ledger(Principal principal, @PathVariable UUID enquiry) {
        var quote = agreement(principal,enquiry,false);
        var receipts = db.queryForList("""
            select receipt_id,sequence_no,received_on::text,recorded_at,method,reference,amount,balance_after
            from payments where quote_id=? order by sequence_no desc
            """,quote.get("id"));
        var total = (BigDecimal)quote.get("offered_total");
        var balance = receipts.isEmpty() ? total : (BigDecimal)receipts.getFirst().get("balance_after");
        return Map.of("receipts",receipts,"balance",balance,"paid",total.subtract(balance));
    }

    @ExceptionHandler(DuplicateKeyException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    void duplicate() {}

    @PostMapping
    public Map<String,Object> recordPayment(Principal principal, @PathVariable UUID enquiry,
                                            @Valid @RequestBody Payment p) {
        // Serialize writers on the agreement before reading the last receipt.
        var quote = agreement(principal,enquiry,true);
        if (!p.quoteId().equals(quote.get("id"))) throw new ResponseStatusException(HttpStatus.CONFLICT);
        String reference = p.reference().strip();
        var existing = db.queryForList("""
            select receipt_id,quote_id=? and amount=? and received_on=? and method=? and reference=? as identical
            from payments where request_id=?
            """,p.quoteId(),p.amount(),p.receivedOn(),p.method(),reference,p.requestId());
        if (!existing.isEmpty()) {
            if (!Boolean.TRUE.equals(existing.getFirst().get("identical")))
                throw new ResponseStatusException(HttpStatus.CONFLICT);
            return Map.of("receipt_id",existing.getFirst().get("receipt_id"));
        }
        if ("Closed".equals(quote.get("status"))) throw new ResponseStatusException(HttpStatus.CONFLICT);
        var last = db.queryForList("""
            select sequence_no,balance_after from payments where quote_id=? order by sequence_no desc limit 1
            """,p.quoteId());
        int previous = last.isEmpty()?0:(int)last.getFirst().get("sequence_no");
        if (previous!=p.previous()) throw new ResponseStatusException(HttpStatus.CONFLICT);
        var balance = (BigDecimal)(last.isEmpty()?quote.get("offered_total"):last.getFirst().get("balance_after"));
        if (p.amount().compareTo(balance)>0 || p.receivedOn().isAfter(LocalDate.now(ZoneId.of("Asia/Kolkata"))))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        UUID receipt = db.queryForObject("""
            insert into payments(quote_id,request_id,sequence_no,received_on,method,reference,amount,balance_after)
            values(?,?,?,?,?,?,?,?) returning receipt_id
            """,UUID.class,p.quoteId(),p.requestId(),previous+1,p.receivedOn(),p.method(),reference,p.amount(),
                balance.subtract(p.amount()));
        return Map.of("receipt_id",receipt);
    }
}
