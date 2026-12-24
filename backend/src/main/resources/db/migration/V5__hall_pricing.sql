ALTER TABLE halls ADD UNIQUE (tenant_id, id);

CREATE TABLE hall_slots (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    hall_id uuid NOT NULL,
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
    starts time NOT NULL,
    ends time NOT NULL,
    currency text NOT NULL CHECK (currency IN ('INR','PKR','USD','AED','GBP','EUR')),
    rate numeric(12,2) NOT NULL CHECK (rate >= 0),
    active boolean NOT NULL DEFAULT true,
    CHECK (starts <> ends),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, hall_id, starts, ends),
    FOREIGN KEY (tenant_id, hall_id) REFERENCES halls(tenant_id, id)
);
CREATE UNIQUE INDEX unique_slot_name ON hall_slots(tenant_id, hall_id, lower(name));

CREATE TABLE rental_packages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    slot_id uuid NOT NULL,
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
    inclusions text NOT NULL CHECK (length(trim(inclusions)) BETWEEN 1 AND 1000),
    total numeric(12,2) NOT NULL CHECK (total >= 0),
    active boolean NOT NULL DEFAULT true,
    FOREIGN KEY (tenant_id, slot_id) REFERENCES hall_slots(tenant_id, id)
);
CREATE UNIQUE INDEX unique_package_name ON rental_packages(tenant_id, slot_id, lower(name));

ALTER TABLE hall_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE hall_slots FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_slots ON hall_slots
    USING (tenant_id = aavsar_tenant_id() AND can_manage_venues())
    WITH CHECK (tenant_id = aavsar_tenant_id() AND can_manage_venues());
ALTER TABLE rental_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE rental_packages FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_packages ON rental_packages
    USING (tenant_id = aavsar_tenant_id() AND can_manage_venues())
    WITH CHECK (tenant_id = aavsar_tenant_id() AND can_manage_venues());

DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'aavsar_runtime') THEN
        GRANT SELECT, INSERT(hall_id,name,starts,ends,currency,rate), UPDATE(name,starts,ends,rate,active) ON hall_slots TO aavsar_runtime;
        GRANT SELECT, INSERT(slot_id,name,inclusions,total), UPDATE(name,inclusions,total,active) ON rental_packages TO aavsar_runtime;
    END IF;
END $$;
