CREATE TABLE quotations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    enquiry_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    issued_at timestamptz NOT NULL DEFAULT now(),
    accepted_at timestamptz,
    currency text NOT NULL CHECK (currency IN ('INR','PKR','USD','AED','GBP','EUR')),
    snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
    standard_total numeric(16,2) NOT NULL CHECK (standard_total >= 0),
    offered_total numeric(16,2) NOT NULL CHECK (offered_total >= 0),
    terms text NOT NULL DEFAULT '',
    internal_note text NOT NULL DEFAULT '',
    FOREIGN KEY (tenant_id,enquiry_id) REFERENCES enquiries(tenant_id,id),
    UNIQUE (tenant_id,enquiry_id,revision)
);
CREATE UNIQUE INDEX one_accepted_quote ON quotations(tenant_id,enquiry_id)
    WHERE accepted_at IS NOT NULL;
ALTER TABLE quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE quotations FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_quotes ON quotations
    USING (tenant_id=aavsar_tenant_id() AND can_manage_enquiries() AND can_manage_venues());

DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT SELECT, INSERT(enquiry_id,revision,currency,snapshot,standard_total,offered_total,terms,internal_note),
            UPDATE(accepted_at) ON quotations TO aavsar_runtime;
    END IF;
END $$;
