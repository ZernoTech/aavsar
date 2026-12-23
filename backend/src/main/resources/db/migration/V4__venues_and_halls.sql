CREATE TABLE venues (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id() REFERENCES tenants(id),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 150),
    address text NOT NULL CHECK (length(btrim(address)) BETWEEN 1 AND 500),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX venue_name_per_business ON venues(tenant_id, lower(btrim(name)));

CREATE TABLE halls (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    venue_id uuid NOT NULL,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
    capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 1000000),
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, venue_id) REFERENCES venues(tenant_id, id)
);
CREATE UNIQUE INDEX hall_name_per_venue ON halls(tenant_id, venue_id, lower(btrim(name)));

CREATE FUNCTION can_manage_venues() RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT FROM public.tenants t
        JOIN public.tenant_memberships m ON m.tenant_id = t.id
        JOIN public.role_permissions p ON p.role_code = m.role_code
        WHERE t.id = public.aavsar_tenant_id() AND m.user_id = public.aavsar_user_id()
            AND t.active AND m.active AND m.role_code = 'OWNER' AND p.permission_code = 'venues.manage'
    )
$$;

ALTER TABLE venues ENABLE ROW LEVEL SECURITY;
ALTER TABLE venues FORCE ROW LEVEL SECURITY;
CREATE POLICY manage_venues ON venues
    USING (tenant_id = aavsar_tenant_id() AND can_manage_venues())
    WITH CHECK (tenant_id = aavsar_tenant_id() AND can_manage_venues());
ALTER TABLE halls ENABLE ROW LEVEL SECURITY;
ALTER TABLE halls FORCE ROW LEVEL SECURITY;
CREATE POLICY manage_halls ON halls
    USING (tenant_id = aavsar_tenant_id() AND can_manage_venues())
    WITH CHECK (tenant_id = aavsar_tenant_id() AND can_manage_venues());

DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'aavsar_runtime') THEN
        GRANT SELECT, INSERT(name,address), UPDATE(name,address) ON venues TO aavsar_runtime;
        GRANT SELECT, INSERT(venue_id,name,capacity), UPDATE(name,capacity,active) ON halls TO aavsar_runtime;
    END IF;
END $$;
