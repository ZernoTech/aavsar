BEGIN READ ONLY;
SET LOCAL ROLE aavsar_runtime;
DO $$
BEGIN
    PERFORM set_config('aavsar.user_id','00000000-0000-0000-0000-000000000011',true);
    PERFORM set_config('aavsar.tenant_id','00000000-0000-0000-0000-000000000001',true);
    IF (SELECT count(*) FROM tenants) <> 1 OR (SELECT count(*) FROM bookings) <> 6000
        OR (SELECT sum(amount) FROM payments) IS DISTINCT FROM 6000000::numeric THEN
        RAISE EXCEPTION 'First business totals failed';
    END IF;
    PERFORM set_config('aavsar.tenant_id','00000000-0000-0000-0000-000000000002',true);
    IF EXISTS (SELECT FROM bookings) OR EXISTS (SELECT FROM payments) THEN
        RAISE EXCEPTION 'Owner permissions leaked into a staff membership';
    END IF;
    PERFORM set_config('aavsar.user_id','00000000-0000-0000-0000-000000000012',true);
    IF (SELECT count(*) FROM tenants) <> 1 OR (SELECT count(*) FROM bookings) <> 6000
        OR (SELECT sum(amount) FROM payments) IS DISTINCT FROM 12000000::numeric THEN
        RAISE EXCEPTION 'Second business totals failed';
    END IF;
    PERFORM set_config('aavsar.tenant_id','00000000-0000-0000-0000-000000000001',true);
    IF EXISTS (SELECT FROM bookings) OR EXISTS (SELECT FROM payments) THEN
        RAISE EXCEPTION 'Non-member could see protected records';
    END IF;
END $$;
ROLLBACK;

-- Replay an external venue closure against this restored fixture only.
BEGIN;
SET LOCAL aavsar.closed_venue='00000000-0000-0000-0000-000000000001';
\ir ../../../scripts/privacy/restrict-closed-venue.sql
\ir ../../../scripts/privacy/restrict-closed-venue.sql
DO $$
BEGIN
    IF (SELECT active FROM public.tenants WHERE id='00000000-0000-0000-0000-000000000001') IS DISTINCT FROM false
        OR (SELECT active FROM public.tenants WHERE id='00000000-0000-0000-0000-000000000002') IS DISTINCT FROM true
        OR (SELECT count(*) FROM public.bookings) <> 12000
        OR (SELECT sum(amount) FROM public.payments) <> 18000000 THEN
        RAISE EXCEPTION 'Restore closure or retained ledger verification failed';
    END IF;
END $$;
ROLLBACK;
