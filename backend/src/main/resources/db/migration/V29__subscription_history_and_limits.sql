-- Generated on approval, including existing renewals. Legacy operator notes remain separate.
ALTER TABLE public.platform_renewals ADD COLUMN approval_id bigint GENERATED ALWAYS AS IDENTITY,
    ALTER COLUMN reference DROP NOT NULL;
ALTER TABLE public.platform_renewals ADD COLUMN approval_number text GENERATED ALWAYS AS
    ('SUB-' || upper(left(business_id::text,8)) || '-' || approval_id::text) STORED UNIQUE;

CREATE FUNCTION public.owner_subscription_history() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('number',r.approval_number,'at',r.approved_at,
        'until',r.paid_until,'plan',r.plan) ORDER BY r.approved_at DESC,r.approval_id DESC),'[]'::jsonb)
    FROM public.platform_renewals r
    WHERE r.business_id=public.aavsar_tenant_id()
        AND EXISTS (SELECT FROM public.tenant_memberships m JOIN public.app_users u ON m.user_id=u.id
            JOIN public.tenants t ON t.id=m.tenant_id
            WHERE m.tenant_id=r.business_id AND m.user_id=public.aavsar_user_id()
            AND m.role_code='OWNER' AND m.active AND u.active AND t.active)
$$;

ALTER TABLE public.subscription_plans ADD COLUMN spaces integer CHECK (spaces>0),
    ADD COLUMN staff integer CHECK (staff>0);
CREATE FUNCTION public.publish_plan(label text, duration integer, price numeric, space_cap integer, staff_cap integer)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
    INSERT INTO public.subscription_plans(name,months,inr,spaces,staff)
        VALUES(btrim(label),duration,price,space_cap,staff_cap)
    ON CONFLICT DO NOTHING RETURNING true
$$;

CREATE OR REPLACE FUNCTION public.plan_catalog() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY name,months),'[]'::jsonb)
    FROM (SELECT id,name,months,inr,spaces,staff FROM public.subscription_plans WHERE archived_at IS NULL) p
$$;

-- A pending manual request can acquire a price once. Change the timestamp
-- used for optimistic approval so old admin screens cannot approve stale terms.
CREATE OR REPLACE FUNCTION public.request_plan(chosen uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    offer jsonb;
    existing public.tenants%ROWTYPE;
BEGIN
    SELECT * INTO existing FROM public.tenants WHERE id=public.aavsar_tenant_id()
        AND active AND subscription_hold IS NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    IF existing.renewal_requested_at IS NOT NULL AND (existing.requested_plan IS NOT NULL OR chosen IS NULL) THEN
        RETURN (existing.requested_plan->>'id')::uuid IS NOT DISTINCT FROM chosen;
    END IF;
    IF chosen IS NOT NULL THEN
        SELECT jsonb_build_object('id',id,'name',name,'months',months,'inr',inr,'spaces',spaces,'staff',staff) INTO offer
          FROM public.subscription_plans WHERE id=chosen AND archived_at IS NULL FOR SHARE;
        IF NOT FOUND THEN RETURN false; END IF;
    ELSIF EXISTS(SELECT FROM public.subscription_plans WHERE archived_at IS NULL) THEN RETURN false;
    END IF;
    IF public.request_renewal() IS DISTINCT FROM true THEN RETURN false; END IF;
    UPDATE public.tenants SET requested_plan=offer,
        renewal_requested_at=CASE WHEN existing.renewal_requested_at IS NULL THEN renewal_requested_at
            ELSE greatest(clock_timestamp(),existing.renewal_requested_at + interval '1 microsecond') END
        WHERE id=existing.id;
    RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.platform_directory() RETURNS TABLE (
    id uuid, business text, status text, trial_end timestamptz, paid_end timestamptz,
    grace_end timestamptz, requested timestamptz, history jsonb, current_plan jsonb, requested_plan jsonb, proposed_end date
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT t.id,t.name,CASE WHEN t.active THEN public.subscription_state(t) ELSE 'Disabled' END,
           t.trial_ends_at,t.paid_until,t.grace_until,t.renewal_requested_at,
           coalesce((SELECT jsonb_agg(jsonb_build_object('at',r.approved_at,'until',r.paid_until,
               'by',r.approved_by,'number',r.approval_number,'reference',r.reference,'plan',r.plan) ORDER BY r.approved_at DESC)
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
        VALUES (business,requested,old.paid_until,expiry,operator_name,nullif(btrim(receipt_ref),''),old.requested_plan);
    UPDATE public.tenants SET current_plan=old.requested_plan, requested_plan=NULL,
        paid_until=expiry, grace_until=NULL, renewal_requested_at=NULL
        WHERE id=business;
    RETURN true;
END $$;


-- Lock the business before counting to serialize concurrent additions with renewals.
CREATE FUNCTION public.enforce_plan_capacity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    cap integer;
    used bigint;
BEGIN
    IF NOT NEW.active OR (TG_OP='UPDATE' AND OLD.active) THEN RETURN NEW; END IF;
    SELECT (current_plan->>TG_ARGV[0])::integer INTO cap FROM public.tenants WHERE id=NEW.tenant_id FOR UPDATE;
    IF cap IS NULL THEN RETURN NEW; END IF;
    IF TG_TABLE_NAME='halls' THEN
        SELECT count(*) INTO used FROM public.halls WHERE tenant_id=NEW.tenant_id AND active;
    ELSE
        SELECT count(*) INTO used FROM public.venue_staff WHERE tenant_id=NEW.tenant_id AND active;
    END IF;
    IF used>=cap THEN RAISE EXCEPTION 'Subscription capacity reached' USING ERRCODE='23P29'; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER plan_space_limit BEFORE INSERT OR UPDATE OF active ON public.halls
    FOR EACH ROW EXECUTE FUNCTION public.enforce_plan_capacity('spaces');
CREATE TRIGGER plan_staff_limit BEFORE INSERT OR UPDATE OF active ON public.venue_staff
    FOR EACH ROW EXECUTE FUNCTION public.enforce_plan_capacity('staff');

REVOKE ALL ON FUNCTION public.owner_subscription_history(), public.enforce_plan_capacity(),
    public.publish_plan(text,integer,numeric,integer,integer) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS(SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT EXECUTE ON FUNCTION public.owner_subscription_history() TO aavsar_runtime;
    END IF;
    IF EXISTS(SELECT FROM pg_roles WHERE rolname='aavsar_platform') THEN
        GRANT EXECUTE ON FUNCTION public.publish_plan(text,integer,numeric,integer,integer) TO aavsar_platform;
    END IF;
END $$;
