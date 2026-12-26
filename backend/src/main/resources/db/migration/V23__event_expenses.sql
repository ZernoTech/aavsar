-- A revision contains the entire breakdown. Prior revisions remain available to the owner.
CREATE TABLE event_expenses (
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    booking_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    line_no integer NOT NULL CHECK (line_no BETWEEN 1 AND 100),
    incurred_on date NOT NULL,
    category text NOT NULL CHECK (category IN ('Labour','Utilities','Decoration','Cleaning','Transport','Supplies','Equipment rental','Catering','Other')),
    payee text NOT NULL CHECK (length(payee)<=100),
    description text NOT NULL CHECK (length(description)<=200),
    amount numeric(16,2) NOT NULL CHECK(amount>0),
    previous_total numeric(16,2),
    recorded_by uuid NOT NULL DEFAULT aavsar_user_id(),
    recorded_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
    PRIMARY KEY(tenant_id,booking_id,revision,line_no),
    FOREIGN KEY(tenant_id,booking_id) REFERENCES bookings(tenant_id,id),
    FOREIGN KEY(tenant_id,recorded_by) REFERENCES tenant_memberships(tenant_id,user_id)
);
ALTER TABLE event_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_expenses FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_expenses ON event_expenses USING (
    tenant_id=aavsar_tenant_id() AND can_manage_venues() AND can_manage_enquiries()
) WITH CHECK (
    tenant_id=aavsar_tenant_id() AND recorded_by=aavsar_user_id()
    AND can_manage_venues() AND can_manage_enquiries()
);
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT SELECT,INSERT ON event_expenses TO aavsar_runtime;
    END IF;
END $$;
