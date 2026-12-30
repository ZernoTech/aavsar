\set ON_ERROR_STOP on
BEGIN READ ONLY;
DO $$
BEGIN
    IF (SELECT count(*) FROM tenants) <> 2 OR (SELECT count(*) FROM venues) <> 2
       OR (SELECT count(DISTINCT t.id) FROM tenants t JOIN venues v ON t.id = v.tenant_id
           WHERE t.name IN ('Staging Rose', 'Staging Lotus') AND v.name = t.name || ' Venue'
             AND t.trial_ends_at - t.trial_started_at = interval '720 hours') <> 2 THEN
        RAISE EXCEPTION 'Restored businesses, trials or venue ownership did not match';
    END IF;
    IF (SELECT count(*) FROM bookings) <> 1 OR (SELECT count(*) FROM payments) <> 1
       OR NOT EXISTS (
           SELECT FROM tenants t
           JOIN bookings b ON b.tenant_id = t.id
           JOIN booking_spaces s ON s.tenant_id = t.id AND s.booking_id = b.id
           JOIN quotations q ON q.tenant_id = t.id AND q.enquiry_id = b.enquiry_id
           JOIN payments p ON p.tenant_id = t.id AND p.quote_id = q.id
           WHERE t.name = 'Staging Rose' AND b.event_name = 'Two-day rehearsal'
             AND b.ends - b.starts = interval '48 hours' AND b.starts = s.starts AND b.ends = s.ends
             AND NOT s.released AND q.accepted_at IS NOT NULL AND q.standard_total = 100000
             AND q.offered_total = 90000 AND p.amount = 30000 AND p.balance_after = 60000
       ) THEN
        RAISE EXCEPTION 'Restored reservation, agreed amount, advance or balance did not match';
    END IF;
END $$;
ROLLBACK;
