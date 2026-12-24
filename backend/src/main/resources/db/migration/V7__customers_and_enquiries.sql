INSERT INTO permissions VALUES ('enquiries.manage');
INSERT INTO role_permissions VALUES ('OWNER','enquiries.manage');

CREATE FUNCTION can_manage_enquiries() RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT FROM public.tenants t
        JOIN public.tenant_memberships m ON m.tenant_id=t.id
        JOIN public.role_permissions p ON p.role_code=m.role_code
        WHERE t.id=public.aavsar_tenant_id() AND m.user_id=public.aavsar_user_id()
          AND t.active AND m.active AND m.role_code='OWNER' AND p.permission_code='enquiries.manage'
    )
$$;

CREATE TABLE customers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id() REFERENCES tenants(id),
    name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 150),
    phone text NOT NULL CHECK(phone ~ '^[0-9]{7,15}$'),
    email text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(tenant_id,id)
);
CREATE UNIQUE INDEX customer_contact ON customers(tenant_id,phone,lower(name));

CREATE TABLE enquiries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    customer_id uuid NOT NULL,
    event_name text NOT NULL CHECK(length(trim(event_name)) BETWEEN 1 AND 150),
    start_date date NOT NULL,
    end_date date NOT NULL CHECK(end_date >= start_date),
    guests integer NOT NULL CHECK(guests BETWEEN 1 AND 1000000),
    source text NOT NULL CHECK(source IN ('Walk-in','Phone','WhatsApp','Referral','Other')),
    status text NOT NULL CHECK(status IN ('New','Contacted','Negotiating','Closed')),
    follow_up date,
    notes text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(tenant_id,id),
    FOREIGN KEY(tenant_id,customer_id) REFERENCES customers(tenant_id,id)
);
CREATE INDEX enquiry_customer ON enquiries(tenant_id,customer_id);
CREATE INDEX enquiry_follow_up ON enquiries(tenant_id,follow_up);

CREATE TABLE enquiry_spaces (
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id(),
    enquiry_id uuid NOT NULL,
    hall_id uuid NOT NULL,
    PRIMARY KEY(tenant_id,enquiry_id,hall_id),
    FOREIGN KEY(tenant_id,enquiry_id) REFERENCES enquiries(tenant_id,id),
    FOREIGN KEY(tenant_id,hall_id) REFERENCES halls(tenant_id,id)
);

DO $$
DECLARE
    relation text;
BEGIN
    FOREACH relation IN ARRAY ARRAY['customers','enquiries','enquiry_spaces'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',relation);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',relation);
        EXECUTE format('CREATE POLICY business_only ON %I USING (tenant_id = aavsar_tenant_id() AND can_manage_enquiries()) WITH CHECK (tenant_id = aavsar_tenant_id() AND can_manage_enquiries())',relation);
    END LOOP;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT SELECT, INSERT(name,phone,email), UPDATE(name,phone,email) ON customers TO aavsar_runtime;
        GRANT SELECT, INSERT(customer_id,event_name,start_date,end_date,guests,source,status,follow_up,notes),
            UPDATE(event_name,start_date,end_date,guests,source,status,follow_up,notes) ON enquiries TO aavsar_runtime;
        GRANT SELECT, INSERT(enquiry_id,hall_id), DELETE ON enquiry_spaces TO aavsar_runtime;
    END IF;
END $$;
