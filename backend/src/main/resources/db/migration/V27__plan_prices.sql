-- Platform catalogue is shared. Each request retains its exact agreed offer.
CREATE TABLE public.subscription_plans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 60),
    months integer NOT NULL CHECK(months IN (1,12)),
    inr numeric(12,2) NOT NULL CHECK(inr>0 AND inr<'Infinity'::numeric),
    published_at timestamptz NOT NULL DEFAULT now(),
    archived_at timestamptz
);
CREATE UNIQUE INDEX live_plan ON public.subscription_plans(lower(name),months) WHERE archived_at IS NULL;
ALTER TABLE public.tenants ADD COLUMN current_plan jsonb, ADD COLUMN requested_plan jsonb;
ALTER TABLE public.platform_renewals ADD COLUMN plan jsonb;

CREATE FUNCTION public.plan_catalog() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY name,months),'[]'::jsonb)
    FROM (SELECT id,name,months,inr FROM public.subscription_plans WHERE archived_at IS NULL) p
$$;
CREATE FUNCTION public.publish_plan(label text, duration integer, price numeric) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
    INSERT INTO public.subscription_plans(name,months,inr) VALUES(btrim(label),duration,price)
    ON CONFLICT DO NOTHING RETURNING true
$$;
CREATE FUNCTION public.archive_plan(key_id uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
    UPDATE public.subscription_plans SET archived_at=now() WHERE id=key_id AND archived_at IS NULL RETURNING true
$$;

CREATE FUNCTION public.request_plan(chosen uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    offer jsonb;
    existing public.tenants%ROWTYPE;
BEGIN
    SELECT * INTO existing FROM public.tenants WHERE id=public.aavsar_tenant_id()
        AND active AND subscription_hold IS NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    IF existing.renewal_requested_at IS NOT NULL THEN
        RETURN (existing.requested_plan->>'id')::uuid IS NOT DISTINCT FROM chosen;
    END IF;
    IF chosen IS NOT NULL THEN
        SELECT jsonb_build_object('id',id,'name',name,'months',months,'inr',inr) INTO offer
          FROM public.subscription_plans WHERE id=chosen AND archived_at IS NULL FOR SHARE;
        IF NOT FOUND THEN RETURN false; END IF;
    ELSIF EXISTS(SELECT FROM public.subscription_plans WHERE archived_at IS NULL) THEN RETURN false;
    END IF;
    IF public.request_renewal() IS DISTINCT FROM true THEN RETURN false; END IF;
    UPDATE public.tenants SET requested_plan=offer WHERE id=existing.id;
    RETURN true;
END $$;

-- Round up partial IST days so an early renewal never shortens access.
CREATE FUNCTION public.plan_end(b public.tenants) RETURNS date LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
    SELECT ((greatest((now() AT TIME ZONE 'Asia/Kolkata')::date,
        ((greatest(b.paid_until,b.trial_ends_at,b.grace_until) AT TIME ZONE 'Asia/Kolkata')
            - interval '1 microsecond')::date + 1)
        + make_interval(months => (b.requested_plan->>'months')::integer))::date - 1)
$$;

CREATE FUNCTION public.platform_directory() RETURNS TABLE (
    id uuid, business text, status text, trial_end timestamptz, paid_end timestamptz,
    grace_end timestamptz, requested timestamptz, history jsonb, current_plan jsonb, requested_plan jsonb, proposed_end date
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT t.id,t.name,CASE WHEN t.active THEN public.subscription_state(t) ELSE 'Disabled' END,
           t.trial_ends_at,t.paid_until,t.grace_until,t.renewal_requested_at,
           coalesce((SELECT jsonb_agg(jsonb_build_object('at',r.approved_at,'until',r.paid_until,
               'by',r.approved_by,'reference',r.reference,'plan',r.plan) ORDER BY r.approved_at DESC)
               FROM public.platform_renewals r WHERE r.business_id=t.id),'[]'::jsonb), t.current_plan, t.requested_plan, public.plan_end(t)
    FROM public.tenants t ORDER BY t.renewal_requested_at NULLS LAST,t.name,t.id
$$;

CREATE OR REPLACE FUNCTION public.platform_approve(business uuid, requested timestamptz, through_date date,
    operator_name text, receipt_ref text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    old public.tenants%ROWTYPE;
    expiry timestamptz := (through_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata';
BEGIN
    SELECT * INTO old FROM public.tenants WHERE id=business AND active AND subscription_hold IS NULL
        AND renewal_requested_at=requested FOR UPDATE;
    IF NOT FOUND OR (old.requested_plan IS NOT NULL AND through_date IS DISTINCT FROM public.plan_end(old))
       OR expiry IS NULL OR NOT isfinite(expiry)
       OR expiry <= greatest(now(),old.paid_until,old.grace_until,old.trial_ends_at) THEN
        RETURN false;
    END IF;
    INSERT INTO public.platform_renewals(business_id,requested_at,previous_until,paid_until,approved_by,reference,plan)
        VALUES (business,requested,old.paid_until,expiry,operator_name,btrim(receipt_ref),old.requested_plan);
    UPDATE public.tenants SET current_plan=old.requested_plan, requested_plan=NULL,
        paid_until=expiry, grace_until=NULL, renewal_requested_at=NULL
        WHERE id=business;
    RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.plan_catalog(), public.publish_plan(text,integer,numeric), public.archive_plan(uuid),
    public.request_plan(uuid), public.plan_end(public.tenants), public.platform_directory() FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS(SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        REVOKE EXECUTE ON FUNCTION public.request_renewal() FROM aavsar_runtime;
        GRANT EXECUTE ON FUNCTION public.plan_catalog(), public.request_plan(uuid) TO aavsar_runtime;
    END IF;
    IF EXISTS(SELECT FROM pg_roles WHERE rolname='aavsar_platform') THEN
        GRANT EXECUTE ON FUNCTION public.plan_catalog(), public.publish_plan(text,integer,numeric), public.archive_plan(uuid), public.platform_directory() TO aavsar_platform;
    END IF;
END $$;
