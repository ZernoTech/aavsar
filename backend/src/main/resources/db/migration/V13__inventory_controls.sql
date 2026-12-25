ALTER TABLE stock_items
    ADD category varchar(60) NOT NULL DEFAULT 'General',
    ADD unit varchar(24) NOT NULL DEFAULT 'piece',
    ADD minimum integer NOT NULL DEFAULT 0 CHECK(minimum>=0),
    ADD unit_cost numeric(12,2) CHECK(unit_cost>=0);

CREATE TABLE stock_suppliers (
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    name varchar(100) NOT NULL,
    contact varchar(120),
    PRIMARY KEY(tenant_id,id)
);
CREATE UNIQUE INDEX supplier_name ON stock_suppliers(tenant_id,lower(name));
ALTER TABLE stock_receipts
    ADD supplier_id uuid,
    ADD purchase_cost numeric(12,2) CHECK(purchase_cost>=0),
    ADD FOREIGN KEY(tenant_id,supplier_id) REFERENCES stock_suppliers(tenant_id,id);

CREATE TABLE stock_recoveries (
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    booking_id uuid NOT NULL,
    item_id uuid NOT NULL,
    kind text NOT NULL CHECK(kind IN ('damaged','missing')),
    quantity integer NOT NULL CHECK(quantity>0),
    previous integer NOT NULL CHECK(previous>=0),
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    recorded_by uuid NOT NULL DEFAULT current_setting('aavsar.user_id')::uuid,
    PRIMARY KEY(tenant_id,booking_id,item_id,kind,previous),
    FOREIGN KEY(tenant_id,booking_id,item_id) REFERENCES booking_stock(tenant_id,booking_id,item_id)
);

DO $$
DECLARE relation text;
BEGIN
    FOREACH relation IN ARRAY ARRAY['stock_suppliers','stock_recoveries'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',relation);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',relation);
        EXECUTE format('CREATE POLICY operations_owner ON %I USING (tenant_id=aavsar_tenant_id() AND can_manage_venues() AND can_manage_enquiries())',relation);
    END LOOP;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT UPDATE(category,unit,minimum,unit_cost) ON stock_items TO aavsar_runtime;
        GRANT SELECT, INSERT(name,contact) ON stock_suppliers TO aavsar_runtime;
        GRANT INSERT(supplier_id,purchase_cost) ON stock_receipts TO aavsar_runtime;
        GRANT SELECT, INSERT(booking_id,item_id,kind,quantity,previous) ON stock_recoveries TO aavsar_runtime;
    END IF;
END $$;
