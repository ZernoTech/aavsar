\set ON_ERROR_STOP on
BEGIN READ ONLY;
DO $$
BEGIN
    IF current_database() <> 'aavsar_db' OR to_regclass('public.owner_auth_history') IS NULL
        OR to_regclass('public.operating_expenses') IS NULL
        OR to_regclass('public.payments') IS NULL
        OR to_regclass('public.booking_spaces') IS NULL
        OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.booking_spaces'::regclass
                       AND conname='no_overlapping_bookings' AND convalidated)
        OR NOT has_function_privilege('aavsar_platform','public.platform_businesses()','EXECUTE')
        OR NOT has_table_privilege('aavsar_runtime','public.bookings','SELECT')
        OR has_table_privilege('aavsar_runtime','public.owner_credentials','SELECT')
        OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace
                   AND relkind IN ('r','p') AND has_any_column_privilege('aavsar_platform',oid,'SELECT,INSERT,UPDATE,REFERENCES')) THEN
        RAISE EXCEPTION 'Missing Aavsar schema, constraints or role protections';
    END IF;
END $$;
SET LOCAL ROLE aavsar_runtime;
DO $$
BEGIN
    IF NOT row_security_active('public.tenants') OR NOT row_security_active('public.bookings')
       OR NOT row_security_active('public.payments') OR EXISTS (SELECT FROM public.tenants)
       OR EXISTS (SELECT FROM public.bookings) OR EXISTS (SELECT FROM public.payments) THEN
        RAISE EXCEPTION 'Restored tenant isolation check failed';
    END IF;
END $$;
ROLLBACK;
