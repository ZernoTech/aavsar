CREATE TABLE operating_expenses (
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    id uuid NOT NULL,
    category text NOT NULL CHECK(category IN ('Rent','Salaries','Utilities','Maintenance','Insurance','Marketing','Administration','Other')),
    description text NOT NULL CHECK(length(trim(description)) BETWEEN 1 AND 160),
    payee text NOT NULL CHECK(length(payee)<=100),
    currency text NOT NULL CHECK(currency IN ('INR','PKR','USD','AED','GBP','EUR')),
    amount numeric(16,2) NOT NULL CHECK(amount>0),
    first_date date NOT NULL,
    frequency text NOT NULL CHECK(frequency IN ('Once','Monthly','Yearly')),
    last_date date CHECK(last_date IS NULL OR (last_date>=first_date AND frequency<>'Once')),
    stop_before date CHECK(stop_before>=first_date),
    created_by uuid NOT NULL DEFAULT aavsar_user_id(),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    changed_by uuid,
    changed_at timestamptz,
    PRIMARY KEY(tenant_id,id),
    FOREIGN KEY(tenant_id,created_by) REFERENCES tenant_memberships(tenant_id,user_id),
    FOREIGN KEY(tenant_id,changed_by) REFERENCES tenant_memberships(tenant_id,user_id)
);
ALTER TABLE operating_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE operating_expenses FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_overhead ON operating_expenses USING (
    tenant_id=aavsar_tenant_id() AND can_manage_venues() AND can_manage_enquiries()
);
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT SELECT,INSERT,UPDATE(stop_before,changed_by,changed_at) ON operating_expenses TO aavsar_runtime;
    END IF;
END $$;
