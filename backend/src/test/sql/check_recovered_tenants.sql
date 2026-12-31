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

-- The archive pre-dates closure. Replay the external decision offline, then roll
-- it back so the test never changes the preserved recovery copy.
BEGIN;
DO $$
BEGIN
    IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('aavsar_runtime','aavsar_platform','aavsar_backup')
        AND NOT rolcanlogin) <> 3 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
        OR inet_server_port()=5432 OR (SELECT count(*) FROM public.owner_credentials) <> 2
        OR (SELECT count(*) FROM public.owner_resets) <> 2 OR (SELECT count(*) FROM public.owner_login_codes) <> 2
        OR (SELECT count(*) FROM public.staff_access WHERE encoded IS NOT NULL) <> 2
        OR (SELECT count(*) FROM public.staff_access WHERE digest IS NOT NULL) <> 2
        OR NOT EXISTS (SELECT FROM public.owner_login('owner@example.test'))
        OR NOT EXISTS (SELECT FROM public.owner_login('staff@example.test')) THEN
        RAISE EXCEPTION 'Expected an offline restored archive with pending and active access';
    END IF;
END $$;

-- Temporary snapshots never leave this transaction. Do not print row contents.
CREATE TEMP TABLE owners_before ON COMMIT DROP AS
SELECT c.tenant_id,c.user_id,c.session_version,r.proof AS reset_proof,l.proof AS login_proof
FROM public.owner_credentials c JOIN public.owner_resets r ON r.account=c.user_id
JOIN public.owner_login_codes l ON l.account=c.user_id AND l.version=c.session_version;
CREATE TEMP TABLE staff_before ON COMMIT DROP AS TABLE public.staff_access;
CREATE TEMP TABLE memberships_before ON COMMIT DROP AS TABLE public.tenant_memberships;

SET LOCAL aavsar.closed_venue='00000000-0000-0000-0000-000000000001';
\ir ../../../scripts/privacy/restrict-closed-venue.sql
\ir ../../../scripts/privacy/restrict-closed-venue.sql
DO $$
DECLARE
    closed uuid := current_setting('aavsar.closed_venue')::uuid;
    kept uuid := '00000000-0000-0000-0000-000000000002';
BEGIN
    IF (SELECT count(*) FROM owners_before) <> 2
       OR EXISTS (SELECT FROM public.owner_login('owner@example.test'))
       OR NOT EXISTS (SELECT FROM public.owner_login('staff@example.test') WHERE business_id=kept)
       OR NOT EXISTS (SELECT FROM owners_before b JOIN public.owner_credentials c USING(tenant_id,user_id)
                      WHERE b.tenant_id=closed AND c.session_version<>b.session_version)
       OR (SELECT count(*) FROM public.owner_auth_history WHERE tenant_id=closed AND event='PASSWORD_RESET') <> 1
       OR EXISTS (SELECT FROM public.owner_auth_history WHERE tenant_id=kept)
       OR (SELECT count(*) FROM public.owner_resets) <> 1 OR (SELECT count(*) FROM public.owner_login_codes) <> 1
       OR NOT EXISTS (SELECT FROM owners_before b JOIN public.owner_credentials c USING(tenant_id,user_id,session_version)
                      JOIN public.owner_resets r ON r.account=b.user_id AND r.proof=b.reset_proof
                      JOIN public.owner_login_codes l ON l.account=b.user_id AND l.proof=b.login_proof
                      WHERE b.tenant_id=kept AND l.version=b.session_version) THEN
        RAISE EXCEPTION 'Closure replay did not isolate owner credentials and challenges';
    END IF;
    IF (SELECT count(*) FROM staff_before b JOIN public.staff_access a USING(tenant_id,staff_id)
            WHERE a.tenant_id=closed AND a.generation<>b.generation AND a.encoded IS NULL
              AND a.digest IS NULL AND a.expires IS NULL) <> 2
       OR EXISTS (SELECT FROM staff_before b CROSS JOIN LATERAL public.staff_login(b.handle)
                  WHERE b.tenant_id=closed)
       OR (SELECT count(*) FROM staff_before b JOIN public.staff_access a USING(tenant_id,staff_id)
           WHERE b.tenant_id=kept AND to_jsonb(b)=to_jsonb(a)) <> 2
       OR (SELECT count(*) FROM staff_before b CROSS JOIN LATERAL public.staff_login(b.handle)
           WHERE b.tenant_id=kept) <> 1
       OR EXISTS (TABLE memberships_before EXCEPT TABLE public.tenant_memberships)
       OR EXISTS (TABLE public.tenant_memberships EXCEPT TABLE memberships_before) THEN
        RAISE EXCEPTION 'Closure changed unrelated memberships or failed to revoke staff access';
    END IF;
    IF (SELECT active FROM public.tenants WHERE id=closed) IS DISTINCT FROM false
       OR (SELECT active FROM public.tenants WHERE id=kept) IS DISTINCT FROM true
       OR (SELECT count(*) FROM public.bookings WHERE tenant_id=closed) <> 6000
       OR (SELECT count(*) FROM public.bookings WHERE tenant_id=kept) <> 6000
       OR (SELECT sum(amount) FROM public.payments WHERE tenant_id=closed) IS DISTINCT FROM 6000000::numeric
       OR (SELECT sum(amount) FROM public.payments WHERE tenant_id=kept) IS DISTINCT FROM 12000000::numeric THEN
        RAISE EXCEPTION 'Closure changed a retained ledger or the wrong business';
    END IF;
END $$;
ROLLBACK;

BEGIN READ ONLY;
DO $$
BEGIN
    IF (SELECT count(*) FROM public.tenants WHERE active) <> 2
       OR NOT EXISTS (SELECT FROM public.owner_login('owner@example.test'))
       OR (SELECT count(*) FROM public.owner_login_codes) <> 2
       OR (SELECT count(*) FROM public.staff_access WHERE encoded IS NOT NULL) <> 2
       OR EXISTS (SELECT FROM public.owner_auth_history) THEN
        RAISE EXCEPTION 'Closure rehearsal did not roll back cleanly';
    END IF;
END $$;
ROLLBACK;
\echo Offline recovery, closure replay, tenant separation and rollback passed.
