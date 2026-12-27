\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE aavsar_platform LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT CONNECT ON DATABASE aavsar_db TO aavsar_platform;
GRANT USAGE ON SCHEMA public TO aavsar_platform;
GRANT EXECUTE ON FUNCTION public.platform_businesses(), public.platform_approve(uuid,timestamptz,date,text,text) TO aavsar_platform;
\password aavsar_platform
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_authid WHERE rolname='aavsar_platform' AND rolpassword IS NOT NULL)
    THEN RAISE EXCEPTION 'Platform password required'; END IF;
END $$;
COMMIT;
