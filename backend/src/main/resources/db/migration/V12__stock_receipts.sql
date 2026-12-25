CREATE TABLE stock_receipts (
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    item_id uuid NOT NULL,
    reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 100),
    quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
    received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    recorded_by uuid NOT NULL DEFAULT current_setting('aavsar.user_id')::uuid,
    FOREIGN KEY(tenant_id,item_id) REFERENCES stock_items(tenant_id,id)
);
CREATE UNIQUE INDEX receipt_per_item ON stock_receipts(tenant_id,item_id,lower(reference));
ALTER TABLE stock_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY operations_owner ON stock_receipts USING
    (tenant_id=aavsar_tenant_id() AND can_manage_venues() AND can_manage_enquiries());
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT SELECT, INSERT(item_id,reference,quantity) ON stock_receipts TO aavsar_runtime;
    END IF;
END $$;
