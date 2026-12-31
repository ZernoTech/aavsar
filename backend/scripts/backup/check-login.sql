-- Verify the login used for each fresh dump on the dedicated Aavsar cluster.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
DO $$
BEGIN
    IF current_database() <> 'aavsar_db' OR current_user <> 'aavsar_backup'
       OR session_user <> current_user OR current_setting('default_transaction_read_only') <> 'on'
       OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname=current_user AND rolcanlogin
                      AND rolbypassrls AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit))
       OR EXISTS (SELECT FROM pg_auth_members WHERE member=current_user::regrole OR roleid=current_user::regrole)
       OR has_database_privilege(current_database(),'CREATE') OR has_schema_privilege('public','CREATE')
       OR NOT has_schema_privilege('public','USAGE') OR to_regclass('public.tenants') IS NULL
       OR to_regclass('public.owner_auth_history') IS NULL THEN
        RAISE EXCEPTION 'Unexpected Aavsar backup login or privileges';
    END IF;
    IF EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','v','m','f')
               AND (NOT has_table_privilege(oid,'SELECT')
                    OR has_table_privilege(oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                    OR has_any_column_privilege(oid,'INSERT,UPDATE,REFERENCES')))
       OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='S'
                  AND (NOT has_sequence_privilege(oid,'SELECT') OR has_sequence_privilege(oid,'UPDATE,USAGE')))
       OR EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosecdef
                  AND has_function_privilege(oid,'EXECUTE')) THEN
        RAISE EXCEPTION 'Expected read-only backup privileges on Aavsar objects';
    END IF;
END $$;
ROLLBACK;
