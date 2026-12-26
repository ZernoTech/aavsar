CREATE TABLE staff_session_events (
    tenant_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    actor uuid,
    happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(tenant_id,staff_id) REFERENCES venue_staff(tenant_id,id),
    FOREIGN KEY(tenant_id,actor) REFERENCES tenant_memberships(tenant_id,user_id)
);
CREATE INDEX session_events_recent ON staff_session_events(tenant_id,happened_at DESC);
ALTER TABLE staff_session_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_session_events FORCE ROW LEVEL SECURITY;
CREATE POLICY session_owner ON staff_session_events FOR SELECT USING (
    tenant_id=aavsar_tenant_id() AND EXISTS (SELECT FROM public.staff_roles() r WHERE r.person=staff_id)
);

-- Null actor denotes a successful staff sign-in. An owner actor denotes forced sign-out.
CREATE FUNCTION public.record_staff_login(person uuid,business uuid,version_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    PERFORM FROM public.staff_access a
    WHERE a.staff_id=person AND a.tenant_id=business AND a.generation=version_id
      AND a.encoded IS NOT NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    INSERT INTO public.staff_session_events(tenant_id,staff_id) VALUES(business,person);
    RETURN true;
END $$;

CREATE FUNCTION public.end_staff_sessions(person_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    UPDATE public.staff_access a SET generation=gen_random_uuid()
    WHERE a.tenant_id=public.aavsar_tenant_id() AND a.staff_id=person_id
      AND a.encoded IS NOT NULL AND EXISTS (SELECT FROM public.staff_roles() r WHERE r.person=person_id);
    IF NOT FOUND THEN RETURN false; END IF;
    INSERT INTO public.staff_session_events(tenant_id,staff_id,actor)
    VALUES(public.aavsar_tenant_id(),person_id,public.aavsar_user_id());
    RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.record_staff_login(uuid,uuid,uuid),public.end_staff_sessions(uuid) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT SELECT ON staff_session_events TO aavsar_runtime;
GRANT EXECUTE ON FUNCTION public.record_staff_login(uuid,uuid,uuid),public.end_staff_sessions(uuid) TO aavsar_runtime;
    END IF;
END $$;
