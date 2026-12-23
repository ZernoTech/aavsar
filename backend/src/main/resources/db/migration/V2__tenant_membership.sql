CREATE TABLE tenants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (btrim(name) <> ''),
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app_users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL CHECK (email = btrim(email) AND email <> ''),
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX app_users_email_key ON app_users (lower(email));

CREATE TABLE roles (code text PRIMARY KEY);
CREATE TABLE permissions (code text PRIMARY KEY);
CREATE TABLE role_permissions (
    role_code text REFERENCES roles(code),
    permission_code text REFERENCES permissions(code),
    PRIMARY KEY (role_code, permission_code)
);

INSERT INTO roles VALUES ('OWNER'), ('MANAGER'), ('STAFF');
INSERT INTO permissions VALUES ('tenant.read'), ('members.manage'), ('venues.manage');
INSERT INTO role_permissions VALUES
    ('OWNER', 'tenant.read'), ('OWNER', 'members.manage'), ('OWNER', 'venues.manage'),
    ('MANAGER', 'tenant.read'), ('MANAGER', 'venues.manage'),
    ('STAFF', 'tenant.read');

CREATE TABLE tenant_memberships (
    tenant_id uuid REFERENCES tenants(id),
    user_id uuid REFERENCES app_users(id),
    role_code text NOT NULL REFERENCES roles(code),
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX memberships_by_user ON tenant_memberships (user_id, tenant_id);

-- The backend sets both values locally within each authenticated transaction.
-- A previously used setting may be an empty string on a pooled connection.
CREATE FUNCTION aavsar_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT nullif(current_setting('aavsar.user_id', true), '')::uuid
$$;
CREATE FUNCTION aavsar_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT nullif(current_setting('aavsar.tenant_id', true), '')::uuid
$$;

ALTER TABLE app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_users FORCE ROW LEVEL SECURITY;
CREATE POLICY own_profile ON app_users FOR SELECT
    USING (active AND id = aavsar_user_id());

ALTER TABLE tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY own_membership ON tenant_memberships FOR SELECT
    USING (active AND tenant_id = aavsar_tenant_id() AND user_id = aavsar_user_id()
        AND EXISTS (SELECT 1 FROM app_users u WHERE u.id = user_id));

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY current_business ON tenants FOR SELECT
    USING (active AND id = aavsar_tenant_id()
        AND EXISTS (SELECT 1 FROM tenant_memberships m WHERE m.tenant_id = tenants.id));
