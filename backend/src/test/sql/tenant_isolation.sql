-- Run only in a disposable PostgreSQL database as the test cluster administrator.
BEGIN;
CREATE ROLE aavsar_test_reader NOLOGIN;
GRANT USAGE ON SCHEMA public TO aavsar_test_reader;
GRANT SELECT ON tenants, app_users, tenant_memberships, roles, permissions, role_permissions TO aavsar_test_reader;
GRANT UPDATE ON tenants TO aavsar_test_reader;

INSERT INTO tenants (id, name) VALUES
    ('00000000-0000-0000-0000-000000000001', 'Rose Hall'),
    ('00000000-0000-0000-0000-000000000002', 'Lake Hall');
INSERT INTO app_users (id, email) VALUES
    ('00000000-0000-0000-0000-000000000011', 'owner@example.test'),
    ('00000000-0000-0000-0000-000000000012', 'staff@example.test');
INSERT INTO tenant_memberships (tenant_id, user_id, role_code)
SELECT t.id, u.id, CASE WHEN t.name = 'Rose Hall' THEN 'OWNER' ELSE 'STAFF' END
FROM tenants t CROSS JOIN app_users u
WHERE u.email = 'owner@example.test' OR t.name = 'Lake Hall';

SET LOCAL ROLE aavsar_test_reader;
DO $$
BEGIN
    ASSERT (SELECT count(*) FROM tenants) = 0;
    PERFORM set_config('aavsar.user_id', '00000000-0000-0000-0000-000000000011', true);
    ASSERT (SELECT count(*) FROM tenants) = 0;
    PERFORM set_config('aavsar.tenant_id', '00000000-0000-0000-0000-000000000001', true);
    ASSERT (SELECT count(*) FROM app_users) = 1;
    ASSERT (SELECT count(*) FROM tenants) = 1;
    ASSERT (SELECT name FROM tenants) = 'Rose Hall';
    ASSERT (SELECT role_code FROM tenant_memberships) = 'OWNER';
    UPDATE tenants SET name = 'Forbidden';
    ASSERT NOT FOUND;
    PERFORM set_config('aavsar.tenant_id', '00000000-0000-0000-0000-000000000002', true);
    ASSERT (SELECT name FROM tenants) = 'Lake Hall';
    ASSERT (SELECT role_code FROM tenant_memberships) = 'STAFF';
    ASSERT NOT EXISTS (SELECT FROM tenant_memberships JOIN role_permissions USING (role_code)
                       WHERE permission_code = 'members.manage');
    PERFORM set_config('aavsar.user_id', '00000000-0000-0000-0000-000000000012', true);
    PERFORM set_config('aavsar.tenant_id', '00000000-0000-0000-0000-000000000001', true);
    ASSERT NOT EXISTS (SELECT FROM tenants);
    ASSERT NOT EXISTS (SELECT FROM tenant_memberships);
END $$;
ROLLBACK;
