-- Included by psql inside the provisioning transaction, before CREATE ROLE.
-- Keep the expected version and last script aligned with the approved release.
SET LOCAL search_path = pg_catalog, public, pg_temp;
DO $$
DECLARE
    expected constant integer := 37;
    latest constant text := 'V37__venue_report_permissions.sql';
BEGIN
    IF current_database() <> 'aavsar_db' THEN
        RAISE EXCEPTION 'Expected aavsar_db';
    END IF;
    IF to_regclass('public.flyway_schema_history') IS NULL THEN
        RAISE EXCEPTION 'Missing Aavsar Flyway history. Run migrations through V% before role setup.', expected;
    END IF;

    -- Keep the migration list stable through the grants and password prompt.
    LOCK TABLE public.flyway_schema_history IN SHARE MODE;
    IF EXISTS (SELECT FROM public.flyway_schema_history WHERE success IS NOT TRUE)
       OR (SELECT array_agg(version::text ORDER BY installed_rank)
           FROM public.flyway_schema_history WHERE version IS NOT NULL)
           IS DISTINCT FROM ARRAY(SELECT n::text FROM generate_series(1,expected) AS versions(n) ORDER BY versions.n)
       OR NOT EXISTS (SELECT FROM public.flyway_schema_history
                      WHERE version=expected::text AND type='SQL' AND script=latest)
       OR to_regclass('public.owner_auth_history') IS NULL
       OR to_regprocedure('public.owner_subscription_history()') IS NULL
       OR to_regprocedure('public.platform_directory()') IS NULL THEN
        RAISE EXCEPTION 'Unexpected Aavsar schema. Verify successful Flyway migrations V1 through V% before role setup.', expected;
    END IF;
END $$;
