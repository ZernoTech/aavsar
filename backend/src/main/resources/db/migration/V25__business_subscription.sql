-- Trial timestamps remain the original activation record. Only platform operators
-- may change paid terms, restrictions or clear a renewal request.
ALTER TABLE public.tenants
    ADD COLUMN paid_until timestamptz,
    ADD COLUMN grace_until timestamptz,
    ADD COLUMN subscription_hold text CHECK (subscription_hold IN ('Suspended','Cancelled')),
    ADD COLUMN renewal_requested_at timestamptz,
    ADD CONSTRAINT valid_grace CHECK (grace_until IS NULL OR
        (paid_until IS NOT NULL AND grace_until > paid_until));

CREATE FUNCTION public.subscription_state(b public.tenants) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    SELECT CASE WHEN b.subscription_hold IS NOT NULL THEN b.subscription_hold
        WHEN b.paid_until > now() THEN 'Active'
        WHEN b.grace_until > now() THEN 'Grace period'
        WHEN b.paid_until IS NULL AND b.trial_started_at <= now() AND b.trial_ends_at > now() THEN 'Trial'
        ELSE 'Expired' END
$$;

-- Staff do not have SELECT visibility on the owner profile.
CREATE FUNCTION public.subscription_open(business uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT EXISTS (SELECT FROM public.tenants t WHERE t.id=business AND t.active
        AND public.subscription_state(t) IN ('Trial','Active','Grace period'))
$$;

CREATE FUNCTION public.request_renewal() RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
    UPDATE public.tenants t SET renewal_requested_at=coalesce(t.renewal_requested_at,now())
    WHERE t.id=public.aavsar_tenant_id() AND t.active AND t.subscription_hold IS NULL
      AND EXISTS (SELECT FROM public.tenant_memberships m JOIN public.app_users u ON u.id=m.user_id
        WHERE m.tenant_id=t.id AND m.user_id=public.aavsar_user_id() AND m.role_code='OWNER'
        AND m.active AND u.active)
    RETURNING true
$$;
REVOKE ALL ON FUNCTION public.subscription_open(uuid), public.request_renewal(), public.subscription_state(public.tenants) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT EXECUTE ON FUNCTION public.subscription_open(uuid), public.request_renewal(), public.subscription_state(public.tenants) TO aavsar_runtime;
    END IF;
END $$;
