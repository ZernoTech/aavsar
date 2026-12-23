-- Credentials and pending requests are never granted directly to the web login.
CREATE TABLE owner_requests (
    email text PRIMARY KEY,
    business text NOT NULL CHECK (length(btrim(business)) BETWEEN 1 AND 150),
    source text NOT NULL CHECK (source IN ('SELF', 'ADMIN')),
    code_digest bytea UNIQUE,
    expires_at timestamptz,
    requested_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE owner_credentials (
    user_id uuid PRIMARY KEY REFERENCES app_users(id),
    tenant_id uuid NOT NULL,
    password_hash text NOT NULL,
    FOREIGN KEY (tenant_id, user_id) REFERENCES tenant_memberships(tenant_id, user_id)
);
ALTER TABLE tenants ADD COLUMN trial_started_at timestamptz,
    ADD COLUMN trial_ends_at timestamptz,
    ADD CONSTRAINT trial_duration CHECK (
        (trial_started_at IS NULL AND trial_ends_at IS NULL) OR
        (trial_started_at IS NOT NULL AND trial_ends_at IS NOT NULL
         AND trial_ends_at - trial_started_at = interval '720 hours'));

CREATE FUNCTION public.request_owner(address text, business_name text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO public.owner_requests(email, business, source)
    SELECT lower(btrim(address)), btrim(business_name), 'SELF'
    WHERE NOT EXISTS (SELECT FROM public.app_users WHERE lower(email) = lower(btrim(address)))
    ON CONFLICT DO NOTHING
$$;

CREATE FUNCTION public.activate_owner(code text, encoded text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    pending public.owner_requests%ROWTYPE;
    account uuid;
    business_id uuid;
BEGIN
    DELETE FROM public.owner_requests
        WHERE code_digest = sha256(convert_to(code, 'UTF8')) AND expires_at > now()
        RETURNING * INTO pending;
    IF NOT FOUND THEN RETURN NULL; END IF;
    INSERT INTO public.app_users(email) VALUES (pending.email) RETURNING id INTO account;
    INSERT INTO public.tenants(name, trial_started_at, trial_ends_at)
        VALUES (pending.business, now(), now() + interval '720 hours') RETURNING id INTO business_id;
    INSERT INTO public.tenant_memberships(tenant_id, user_id, role_code)
        VALUES (business_id, account, 'OWNER');
    INSERT INTO public.owner_credentials VALUES (account, business_id, encoded);
    RETURN account;
END $$;

CREATE FUNCTION public.owner_login(address text)
RETURNS TABLE(account_id uuid, business_id uuid, encoded text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT u.id, t.id, c.password_hash
    FROM public.owner_credentials c
    JOIN public.app_users u ON u.id = c.user_id
    JOIN public.tenants t ON t.id = c.tenant_id
    JOIN public.tenant_memberships m ON m.tenant_id = t.id AND m.user_id = u.id
    WHERE lower(u.email) = lower(btrim(address)) AND u.active AND t.active
        AND m.active AND m.role_code = 'OWNER'
$$;

REVOKE ALL ON FUNCTION public.request_owner(text,text), public.activate_owner(text,text),
    public.owner_login(text) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'aavsar_runtime') THEN
        GRANT EXECUTE ON FUNCTION public.request_owner(text,text), public.activate_owner(text,text),
            public.owner_login(text) TO aavsar_runtime;
    END IF;
END $$;
