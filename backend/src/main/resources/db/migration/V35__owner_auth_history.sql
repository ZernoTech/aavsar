-- Browser labels are coarse hints. Never persist a cookie, OTP, password or raw user agent.
CREATE TABLE public.owner_auth_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    event text NOT NULL CHECK (event IN ('PASSWORD','EMAIL_OTP','PASSWORD_FAILED','OTP_FAILED',
        'SIGNED_OUT','REMOTE_SIGN_OUT','TIMEOUT','PASSWORD_RESET')),
    device text NOT NULL CHECK (length(device) BETWEEN 1 AND 80),
    FOREIGN KEY (tenant_id,user_id) REFERENCES public.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX owner_auth_recent ON public.owner_auth_history(tenant_id,user_id,occurred_at DESC,id DESC);
REVOKE ALL ON public.owner_auth_history FROM PUBLIC;
ALTER TABLE public.owner_auth_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_auth_history FORCE ROW LEVEL SECURITY;
CREATE POLICY read_own_auth_history ON public.owner_auth_history FOR SELECT
    USING (tenant_id=public.aavsar_tenant_id() AND user_id=public.aavsar_user_id()
        AND EXISTS (SELECT FROM public.tenant_memberships m WHERE m.tenant_id=public.aavsar_tenant_id()
          AND m.user_id=public.aavsar_user_id() AND m.role_code='OWNER' AND m.active));

CREATE FUNCTION public.record_owner_event(account uuid, business uuid, kind text, label text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    INSERT INTO public.owner_auth_history(tenant_id,user_id,event,device)
    SELECT c.tenant_id,c.user_id,kind,label FROM public.owner_credentials c
    WHERE c.user_id=account AND c.tenant_id=business
      AND kind IN ('PASSWORD','EMAIL_OTP','PASSWORD_FAILED','OTP_FAILED','SIGNED_OUT','REMOTE_SIGN_OUT','TIMEOUT')
$$;
REVOKE ALL ON FUNCTION public.record_owner_event(uuid,uuid,text,text) FROM PUBLIC;

CREATE FUNCTION public.audit_owner_reset() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    INSERT INTO public.owner_auth_history(tenant_id,user_id,event,device)
    VALUES(NEW.tenant_id,NEW.user_id,'PASSWORD_RESET','All sessions ended');
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.audit_owner_reset() FROM PUBLIC;
CREATE TRIGGER audit_owner_reset AFTER UPDATE OF session_version ON public.owner_credentials
    FOR EACH ROW WHEN (OLD.session_version IS DISTINCT FROM NEW.session_version)
    EXECUTE FUNCTION public.audit_owner_reset();

DO $$ BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT SELECT ON public.owner_auth_history TO aavsar_runtime;
        GRANT EXECUTE ON FUNCTION public.record_owner_event(uuid,uuid,text,text) TO aavsar_runtime;
    END IF;
END $$;
