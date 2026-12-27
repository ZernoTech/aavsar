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
        SELECT jsonb_build_object('id',id,'name',name,'months',months,'inr',inr) INTO offer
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
