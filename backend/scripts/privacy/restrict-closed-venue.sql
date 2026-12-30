-- Offline only, inside a transaction. The authorized operator supplies the
-- approved venue UUID using SET LOCAL aavsar.closed_venue. See the runbook.
-- Keep shared identities, memberships, ledger and held records intact.
DO $$
DECLARE
    business uuid := current_setting('aavsar.closed_venue')::uuid;
BEGIN
    IF current_database() <> 'aavsar_db' OR current_user <> 'postgres' OR session_user <> current_user THEN
        RAISE EXCEPTION 'Require isolated Aavsar maintenance access';
    END IF;
    PERFORM FROM public.tenants WHERE id=business FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Unknown venue for closure'; END IF;
    -- The existing version trigger records the reset under PASSWORD_RESET.
    -- Record the separate cause and approval in the external closure register.
    UPDATE public.owner_credentials c SET session_version=gen_random_uuid()
    WHERE c.tenant_id=business AND EXISTS (SELECT FROM public.tenants WHERE id=business AND active);
    UPDATE public.tenants SET active=false WHERE id=business AND active;
    UPDATE public.staff_access SET encoded=NULL,digest=NULL,expires=NULL,generation=gen_random_uuid()
    WHERE tenant_id=business AND (encoded IS NOT NULL OR digest IS NOT NULL);
    DELETE FROM public.owner_resets r USING public.owner_credentials c
        WHERE c.tenant_id=business AND c.user_id=r.account;
    DELETE FROM public.owner_login_codes l USING public.owner_credentials c
        WHERE c.tenant_id=business AND c.user_id=l.account;
END $$;
