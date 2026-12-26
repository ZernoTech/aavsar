ALTER TABLE bookings
    ADD direct_cost numeric(16,2) CHECK(direct_cost IS NULL OR (direct_cost >= 0 AND stage='Closed')),
    ADD cost_revision integer NOT NULL DEFAULT 0 CHECK(cost_revision >= 0);
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT UPDATE(direct_cost,cost_revision) ON bookings TO aavsar_runtime;
    END IF;
END $$;
