-- Run only via scripts/test-local.ps1 after seeding the disposable cluster.
-- The same connection handles committed and rolled-back transactions.
SET plpgsql.check_asserts = on;
BEGIN;
DO $$
BEGIN
    ASSERT (SELECT count(*) FROM tenants) = 2;
    ASSERT NOT EXISTS (
        SELECT FROM pg_roles WHERE rolname IN ('aavsar_runtime','aavsar_platform')
          AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication));
    ASSERT NOT EXISTS (
        SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p')
          AND (has_any_column_privilege('aavsar_platform',oid,'SELECT,INSERT,UPDATE,REFERENCES')
            OR has_table_privilege('aavsar_platform',oid,'DELETE,TRIGGER,TRUNCATE')));
    ASSERT NOT EXISTS (
        SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosecdef
          AND ((proname LIKE 'platform!_%' ESCAPE '!' OR proname IN ('publish_plan','archive_plan'))
            AND has_function_privilege('aavsar_runtime',oid,'EXECUTE')
            OR proname NOT IN ('plan_catalog','publish_plan','archive_plan') AND proname NOT LIKE 'platform!_%' ESCAPE '!'
            AND has_function_privilege('aavsar_platform',oid,'EXECUTE')));
END $$;
SET LOCAL ROLE aavsar_platform;
DO $$
BEGIN
    ASSERT current_user='aavsar_platform';
    ASSERT (SELECT count(*) FROM platform_directory()) = 2;
    BEGIN
        PERFORM 1 FROM customers;
        RAISE EXCEPTION 'Unexpected platform read';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END $$;
COMMIT;

BEGIN;
-- The same user is owner in Rose and staff in Lake. Add a second, independent owner.
INSERT INTO app_users(id,email) VALUES ('00000000-0000-0000-0000-000000000013','second@example.test');
INSERT INTO tenant_memberships(tenant_id,user_id,role_code) VALUES
    ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000013','OWNER');
SET LOCAL ROLE aavsar_runtime;
DO $$
DECLARE
    rose constant text := '00000000-0000-0000-0000-000000000001';
    lake constant text := '00000000-0000-0000-0000-000000000002';
    shared_user constant text := '00000000-0000-0000-0000-000000000011';
    lake_owner constant text := '00000000-0000-0000-0000-000000000013';
    rose_id uuid;
    lake_id uuid;
    relation regclass;
    empty_table boolean;
BEGIN
    ASSERT current_user='aavsar_runtime';
    -- Every table readable by this role except the shared permission dictionary
    -- must enforce row security and expose no records before context is bound.
    FOR relation IN SELECT oid FROM pg_class
        WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p')
          AND relname NOT IN ('roles','permissions','role_permissions')
          AND has_any_column_privilege(oid,'SELECT')
    LOOP
        ASSERT row_security_active(relation) AND (SELECT relforcerowsecurity FROM pg_class WHERE oid=relation),
            format('Row security required on %s',relation);
        EXECUTE format('SELECT NOT EXISTS (SELECT FROM %s)',relation) INTO empty_table;
        ASSERT empty_table, format('Visible before binding on %s',relation);
    END LOOP;
    PERFORM set_config('aavsar.tenant_id',rose,true);
    ASSERT NOT EXISTS (SELECT FROM tenants);
    PERFORM set_config('aavsar.user_id',shared_user,true);
    INSERT INTO venues(name,address) VALUES ('Shared name','Rose address') RETURNING id INTO rose_id;
    INSERT INTO halls(venue_id,name,capacity) VALUES (rose_id,'Main',100);
    PERFORM set_config('aavsar.tenant_id',lake,true);
    ASSERT (SELECT role_code FROM tenant_memberships)='STAFF';
    ASSERT NOT EXISTS (SELECT FROM venues);
    BEGIN
        INSERT INTO venues(name,address) VALUES ('Staff attempt','Lake address');
        RAISE EXCEPTION 'Unexpected staff write';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    PERFORM set_config('aavsar.user_id',lake_owner,true);
    INSERT INTO venues(name,address) VALUES ('Shared name','Lake address') RETURNING id INTO lake_id;
    ASSERT (SELECT id FROM venues)=lake_id;
    ASSERT NOT EXISTS (SELECT FROM halls);
    UPDATE venues SET address='Cross-tenant update' WHERE id=rose_id;
    ASSERT NOT FOUND;
    BEGIN
        INSERT INTO halls(venue_id,name,capacity) VALUES (rose_id,'Wrong parent',100);
        RAISE EXCEPTION 'Unexpected cross-business hall';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    INSERT INTO halls(venue_id,name,capacity) VALUES (lake_id,'Main',200);
    ASSERT (SELECT capacity FROM halls)=200;
    PERFORM set_config('aavsar.tenant_id',rose,true);
    ASSERT NOT EXISTS (SELECT FROM venues);
    PERFORM set_config('aavsar.user_id',shared_user,true);
    ASSERT (SELECT address FROM venues)='Rose address';
    ASSERT (SELECT capacity FROM halls)=100;
END $$;
ROLLBACK;

BEGIN;
SET LOCAL ROLE aavsar_runtime;
DO $$
BEGIN
    ASSERT aavsar_user_id() IS NULL AND aavsar_tenant_id() IS NULL;
    ASSERT NOT EXISTS (SELECT FROM tenants);
    PERFORM set_config('aavsar.user_id','00000000-0000-0000-0000-000000000011',true);
    PERFORM set_config('aavsar.tenant_id','00000000-0000-0000-0000-000000000001',true);
    ASSERT (SELECT name FROM tenants)='Rose Hall';
END $$;
COMMIT;
BEGIN;
SET LOCAL ROLE aavsar_runtime;
DO $$
BEGIN
    ASSERT aavsar_user_id() IS NULL AND aavsar_tenant_id() IS NULL;
    ASSERT NOT EXISTS (SELECT FROM tenants);
    ASSERT NOT EXISTS (SELECT FROM tenant_memberships);
    ASSERT NOT EXISTS (SELECT FROM app_users);
END $$;
ROLLBACK;
