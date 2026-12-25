ALTER TABLE bookings ADD UNIQUE (tenant_id,id),
    ADD COLUMN stage text NOT NULL DEFAULT 'Confirmed'
    CHECK(stage IN ('Confirmed','Preparing','In progress','Completed','Closed','Cancelled'));
UPDATE bookings SET stage='Cancelled' WHERE cancelled_at IS NOT NULL;
ALTER TABLE bookings ADD CHECK ((stage='Cancelled')=(cancelled_at IS NOT NULL));

CREATE TABLE booking_history (
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    booking_id uuid NOT NULL,
    stage text NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    changed_by uuid DEFAULT aavsar_user_id(),
    PRIMARY KEY(tenant_id,booking_id,stage),
    FOREIGN KEY(tenant_id,booking_id) REFERENCES bookings(tenant_id,id)
);
INSERT INTO booking_history(tenant_id,booking_id,stage,changed_at)
    SELECT tenant_id,id,'Confirmed',created_at FROM bookings;
INSERT INTO booking_history(tenant_id,booking_id,stage,changed_at)
    SELECT tenant_id,id,'Cancelled',cancelled_at FROM bookings WHERE cancelled_at IS NOT NULL;

CREATE TABLE booking_tasks (
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    booking_id uuid NOT NULL,
    title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 160),
    assignee text NOT NULL CHECK(length(trim(assignee)) BETWEEN 1 AND 100),
    done boolean NOT NULL DEFAULT false,
    PRIMARY KEY(tenant_id,id),
    FOREIGN KEY(tenant_id,booking_id) REFERENCES bookings(tenant_id,id)
);
CREATE INDEX task_booking ON booking_tasks(tenant_id,booking_id);

CREATE TABLE stock_items (
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100),
    quantity integer NOT NULL CHECK(quantity>=0),
    PRIMARY KEY(tenant_id,id)
);
CREATE UNIQUE INDEX stock_name ON stock_items(tenant_id,lower(name));

CREATE TABLE booking_stock (
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    booking_id uuid NOT NULL,
    item_id uuid NOT NULL,
    quantity integer NOT NULL CHECK(quantity>0),
    issued_at timestamptz,
    released_at timestamptz,
    settled_at timestamptz,
    returned integer NOT NULL DEFAULT 0 CHECK(returned>=0),
    damaged integer NOT NULL DEFAULT 0 CHECK(damaged>=0),
    missing integer NOT NULL DEFAULT 0 CHECK(missing>=0),
    consumed integer NOT NULL DEFAULT 0 CHECK(consumed>=0),
    CHECK(released_at IS NULL OR issued_at IS NULL),
    CHECK(settled_at IS NULL OR issued_at IS NOT NULL),
    CHECK(returned+damaged+missing+consumed=CASE WHEN settled_at IS NULL THEN 0 ELSE quantity END),
    PRIMARY KEY(tenant_id,booking_id,item_id),
    FOREIGN KEY(tenant_id,booking_id) REFERENCES bookings(tenant_id,id),
    FOREIGN KEY(tenant_id,item_id) REFERENCES stock_items(tenant_id,id)
);
CREATE INDEX stock_allocations ON booking_stock(tenant_id,item_id);

DO $$
DECLARE relation text;
BEGIN
    FOREACH relation IN ARRAY ARRAY['booking_history','booking_tasks','stock_items','booking_stock'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',relation);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',relation);
        EXECUTE format('CREATE POLICY operations_owner ON %I USING (tenant_id=aavsar_tenant_id() AND can_manage_venues() AND can_manage_enquiries())',relation);
    END LOOP;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT UPDATE(stage) ON bookings TO aavsar_runtime;
        GRANT SELECT, INSERT(booking_id,stage) ON booking_history TO aavsar_runtime;
        GRANT SELECT, INSERT(booking_id,title,assignee), UPDATE(done) ON booking_tasks TO aavsar_runtime;
        GRANT SELECT, INSERT(name,quantity) ON stock_items TO aavsar_runtime;
        GRANT UPDATE(quantity) ON stock_items TO aavsar_runtime;
GRANT SELECT, INSERT(booking_id,item_id,quantity), UPDATE(quantity,issued_at,returned,damaged,missing,consumed,settled_at,released_at) ON booking_stock TO aavsar_runtime;
    END IF;
END $$;
