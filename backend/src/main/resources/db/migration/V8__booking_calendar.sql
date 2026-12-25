CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Local civil times for the India workspace. Endpoints are exclusive.
CREATE TABLE bookings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    enquiry_id uuid NOT NULL,
    event_name text NOT NULL,
    guests integer NOT NULL CHECK (guests > 0),
    starts timestamp NOT NULL,
    ends timestamp NOT NULL CHECK (ends > starts),
    created_at timestamptz NOT NULL DEFAULT now(),
    cancelled_at timestamptz,
    UNIQUE (tenant_id,id,starts,ends),
    FOREIGN KEY (tenant_id,enquiry_id) REFERENCES enquiries(tenant_id,id)
);
CREATE UNIQUE INDEX one_live_booking_per_enquiry ON bookings(tenant_id,enquiry_id)
    WHERE cancelled_at IS NULL;

CREATE TABLE booking_spaces (
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    booking_id uuid NOT NULL,
    hall_id uuid NOT NULL,
    starts timestamp NOT NULL,
    ends timestamp NOT NULL,
    released boolean NOT NULL DEFAULT false,
    PRIMARY KEY(tenant_id,booking_id,hall_id),
    FOREIGN KEY(tenant_id,booking_id,starts,ends) REFERENCES bookings(tenant_id,id,starts,ends),
    FOREIGN KEY(tenant_id,hall_id) REFERENCES halls(tenant_id,id),
    CONSTRAINT no_overlapping_bookings EXCLUDE USING gist (
        tenant_id WITH =, hall_id WITH =, tsrange(starts,ends,'[)') WITH &&
    ) WHERE (NOT released)
);

ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings FORCE ROW LEVEL SECURITY;
CREATE POLICY calendar_owner ON bookings
    USING (tenant_id=aavsar_tenant_id() AND can_manage_enquiries() AND can_manage_venues());
ALTER TABLE booking_spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_spaces FORCE ROW LEVEL SECURITY;
CREATE POLICY calendar_spaces_owner ON booking_spaces
    USING (tenant_id=aavsar_tenant_id() AND can_manage_enquiries() AND can_manage_venues());

DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT SELECT, INSERT(enquiry_id,event_name,guests,starts,ends), UPDATE(cancelled_at) ON bookings TO aavsar_runtime;
        GRANT SELECT, INSERT(booking_id,hall_id,starts,ends), UPDATE(released) ON booking_spaces TO aavsar_runtime;
    END IF;
END $$;
