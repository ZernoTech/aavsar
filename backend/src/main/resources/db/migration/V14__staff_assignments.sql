CREATE TABLE venue_staff (
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    name varchar(100) NOT NULL CHECK(length(trim(name))>0),
    job varchar(80) NOT NULL CHECK(length(trim(job))>0),
    phone varchar(24) NOT NULL DEFAULT '',
    active boolean NOT NULL DEFAULT true,
    PRIMARY KEY(tenant_id,id)
);
ALTER TABLE venue_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_staff FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_owner ON venue_staff USING
    (tenant_id=aavsar_tenant_id() AND can_manage_venues() AND can_manage_enquiries());

ALTER TABLE booking_tasks ADD staff_id uuid, ADD due_on date,
    ADD FOREIGN KEY(tenant_id,staff_id) REFERENCES venue_staff(tenant_id,id);
CREATE INDEX staff_tasks ON booking_tasks(tenant_id,staff_id,due_on);
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT SELECT, INSERT(name,job,phone), UPDATE(name,job,phone,active) ON venue_staff TO aavsar_runtime;
        GRANT INSERT(staff_id,due_on), UPDATE(staff_id,due_on,assignee) ON booking_tasks TO aavsar_runtime;
    END IF;
END $$;
