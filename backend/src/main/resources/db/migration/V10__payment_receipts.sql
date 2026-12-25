ALTER TABLE quotations ADD UNIQUE (tenant_id,id);
CREATE TABLE payments (
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    quote_id uuid NOT NULL,
    request_id uuid NOT NULL,
    receipt_id uuid NOT NULL DEFAULT gen_random_uuid(),
    sequence_no integer NOT NULL CHECK (sequence_no > 0),
    received_on date NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    recorded_by uuid NOT NULL DEFAULT aavsar_user_id(),
    method text NOT NULL CHECK (method IN ('Cash','UPI','Bank transfer','Card','Cheque','Other')),
    reference text NOT NULL CHECK (length(reference)<=100),
    amount numeric(16,2) NOT NULL CHECK(amount>0),
    balance_after numeric(16,2) NOT NULL CHECK(balance_after>=0),
    PRIMARY KEY (tenant_id,receipt_id),
    UNIQUE (tenant_id,request_id),
    UNIQUE (tenant_id,quote_id,sequence_no),
    FOREIGN KEY (tenant_id,quote_id) REFERENCES quotations(tenant_id,id),
    FOREIGN KEY (tenant_id,recorded_by) REFERENCES tenant_memberships(tenant_id,user_id)
);
CREATE UNIQUE INDEX unique_payment_reference ON payments(tenant_id,method,lower(reference))
    WHERE reference <> '';
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_payments ON payments
    USING (tenant_id=aavsar_tenant_id() AND can_manage_enquiries() AND can_manage_venues());

DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT SELECT, INSERT(quote_id,request_id,sequence_no,received_on,method,reference,amount,balance_after)
            ON payments TO aavsar_runtime;
    END IF;
END $$;
