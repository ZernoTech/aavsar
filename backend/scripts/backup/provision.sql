-- Run once, on a dedicated Aavsar cluster. Never grant this role to an application login.
\set ON_ERROR_STOP on
\getenv backup_secret AAVSAR_BACKUP_SECRET
BEGIN;
DO $$
BEGIN
    IF current_database() <> 'aavsar_db' OR current_user <> 'postgres'
       OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime')
       OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_platform')
       OR to_regclass('public.owner_auth_history') IS NULL THEN
        RAISE EXCEPTION 'Check the database, migrations and application roles before setup';
    END IF;
END $$;
-- Fail rather than re-purpose an existing role. BYPASSRLS is required by pg_dump
-- on forced-RLS tables. Grant reads only in this database's application schema.
SET LOCAL password_encryption = 'scram-sha-256';
CREATE ROLE aavsar_backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT
    NOREPLICATION BYPASSRLS CONNECTION LIMIT 2 PASSWORD :'backup_secret';
ALTER ROLE aavsar_backup SET default_transaction_read_only = on;
GRANT CONNECT ON DATABASE aavsar_db TO aavsar_backup;
GRANT USAGE ON SCHEMA public TO aavsar_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO aavsar_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO aavsar_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT ON TABLES TO aavsar_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT ON SEQUENCES TO aavsar_backup;
COMMIT;
