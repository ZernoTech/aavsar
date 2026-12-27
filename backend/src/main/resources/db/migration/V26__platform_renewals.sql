-- Access is granted separately to the platform service, never aavsar_runtime.
CREATE TABLE public.platform_renewals (
    business_id uuid NOT NULL REFERENCES public.tenants(id),
    requested_at timestamptz NOT NULL,
    approved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    previous_until timestamptz,
    paid_until timestamptz NOT NULL,
    approved_by text NOT NULL,
    reference text NOT NULL CHECK (length(btrim(reference)) BETWEEN 1 AND 100),
    PRIMARY KEY (business_id,requested_at)
);
REVOKE ALL ON public.platform_renewals FROM PUBLIC;

CREATE FUNCTION public.platform_businesses() RETURNS TABLE (
    id uuid, business text, status text, trial_end timestamptz, paid_end timestamptz,
    grace_end timestamptz, requested timestamptz, history jsonb
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT t.id,t.name,CASE WHEN t.active THEN public.subscription_state(t) ELSE 'Disabled' END,
           t.trial_ends_at,t.paid_until,t.grace_until,t.renewal_requested_at,
           coalesce((SELECT jsonb_agg(jsonb_build_object('at',r.approved_at,'until',r.paid_until,
               'by',r.approved_by,'reference',r.reference) ORDER BY r.approved_at DESC)
               FROM public.platform_renewals r WHERE r.business_id=t.id),'[]'::jsonb)
    FROM public.tenants t ORDER BY t.renewal_requested_at NULLS LAST,t.name,t.id
$$;

CREATE FUNCTION public.platform_approve(business uuid, requested timestamptz, through_date date,
    operator_name text, receipt_ref text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    old public.tenants%ROWTYPE;
    expiry timestamptz := (through_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata';
BEGIN
    SELECT * INTO old FROM public.tenants WHERE id=business AND active AND subscription_hold IS NULL
        AND renewal_requested_at=requested FOR UPDATE;
    IF NOT FOUND OR expiry IS NULL OR NOT isfinite(expiry)
       OR expiry <= greatest(now(),old.paid_until,old.grace_until,old.trial_ends_at) THEN
        RETURN false;
    END IF;
    INSERT INTO public.platform_renewals(business_id,requested_at,previous_until,paid_until,approved_by,reference)
        VALUES (business,requested,old.paid_until,expiry,operator_name,btrim(receipt_ref));
    UPDATE public.tenants SET paid_until=expiry, grace_until=NULL, renewal_requested_at=NULL
        WHERE id=business;
    RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.platform_businesses(), public.platform_approve(uuid,timestamptz,date,text,text) FROM PUBLIC;
