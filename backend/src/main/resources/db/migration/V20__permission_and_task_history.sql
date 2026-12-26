ALTER TABLE business_roles ADD revision integer NOT NULL DEFAULT 1,
    ADD archived boolean NOT NULL DEFAULT false;
CREATE TABLE role_edits (
    tenant_id uuid NOT NULL, code text NOT NULL, revision integer NOT NULL,
    actor uuid NOT NULL, happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    before_flags text NOT NULL, after_flags text NOT NULL,
    PRIMARY KEY(tenant_id,code,revision),
    FOREIGN KEY(tenant_id,code) REFERENCES business_roles(tenant_id,code)
);
CREATE TABLE task_events (
    tenant_id uuid NOT NULL, task_id uuid NOT NULL, actor uuid NOT NULL,
    actor_label text NOT NULL, done boolean NOT NULL,
    happened_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX task_timeline ON task_events(tenant_id,task_id,happened_at DESC);
ALTER TABLE role_edits ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_edits FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_read ON role_edits FOR SELECT USING (tenant_id=aavsar_tenant_id()
    AND can_manage_venues() AND can_manage_enquiries());
ALTER TABLE task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_events FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_read ON task_events FOR SELECT USING (tenant_id=aavsar_tenant_id()
    AND can_manage_venues() AND can_manage_enquiries());

CREATE FUNCTION public.role_flags(r public.business_roles) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
    SELECT CASE WHEN r.archived THEN 'Archived' ELSE concat_ws(', ',
        CASE WHEN r.team THEN 'Team tasks' ELSE 'Own tasks' END,
        CASE WHEN r.stock THEN 'Stock' END, CASE WHEN r.collections THEN 'Collections' END) END
$$;

CREATE FUNCTION public.audit_role_edit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    IF OLD.archived OR (NEW.team,NEW.stock,NEW.collections,NEW.archived)
        =(OLD.team,OLD.stock,OLD.collections,OLD.archived) THEN RETURN NULL; END IF;
    IF NEW.archived AND EXISTS (SELECT FROM public.staff_access
        WHERE tenant_id=OLD.tenant_id AND custom_code=OLD.code) THEN RETURN NULL; END IF;
    NEW.revision:=OLD.revision+1;
    INSERT INTO public.role_edits(tenant_id,code,revision,actor,before_flags,after_flags)
    VALUES(OLD.tenant_id,OLD.code,NEW.revision,public.aavsar_user_id(),public.role_flags(OLD),public.role_flags(NEW));
    UPDATE public.staff_access SET generation=gen_random_uuid()
        WHERE tenant_id=OLD.tenant_id AND custom_code=OLD.code;
    RETURN NEW;
END $$;
CREATE TRIGGER audit_role BEFORE UPDATE ON business_roles FOR EACH ROW EXECUTE FUNCTION public.audit_role_edit();

CREATE OR REPLACE FUNCTION public.set_staff_role(person_id uuid,expected text,requested text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    IF (requested NOT IN ('STAFF','EVENT_MANAGER','STOCK_VIEWER','ACCOUNTS_VIEWER') AND NOT EXISTS (
        SELECT FROM public.business_roles c WHERE c.tenant_id=public.aavsar_tenant_id() AND c.code=requested))
        OR requested=expected OR requested IS NULL THEN RETURN false; END IF;
    IF requested NOT IN ('STAFF','EVENT_MANAGER','STOCK_VIEWER','ACCOUNTS_VIEWER') THEN
        PERFORM FROM public.business_roles WHERE tenant_id=public.aavsar_tenant_id()
            AND code=requested AND NOT archived FOR SHARE;
        IF NOT FOUND THEN RETURN false; END IF;
    END IF;
    UPDATE public.staff_access a SET role_code=requested
        WHERE a.tenant_id=public.aavsar_tenant_id() AND a.staff_id=person_id AND a.role_code=expected
        AND a.encoded IS NOT NULL AND EXISTS (SELECT FROM public.staff_roles() r WHERE r.person=person_id)
        AND EXISTS (SELECT FROM public.venue_staff s WHERE s.tenant_id=a.tenant_id AND s.id=a.staff_id AND s.active);
    RETURN FOUND;
END $$;


CREATE FUNCTION public.audit_owner_task() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    INSERT INTO public.task_events(tenant_id,task_id,actor,actor_label,done)
    VALUES(NEW.tenant_id,NEW.id,public.aavsar_user_id(),'Owner',NEW.done);
    RETURN NEW;
END $$;
CREATE TRIGGER owner_task_event AFTER UPDATE OF done ON booking_tasks
    FOR EACH ROW WHEN (OLD.done IS DISTINCT FROM NEW.done AND current_user='aavsar_runtime')
    EXECUTE FUNCTION public.audit_owner_task();

CREATE OR REPLACE FUNCTION public.employee_finish(person uuid,business uuid,version_id uuid,task uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE current_role_code text;
BEGIN
    PERFORM FROM public.bookings b JOIN public.booking_tasks k ON k.booking_id=b.id AND k.tenant_id=b.tenant_id
        WHERE b.tenant_id=business AND k.id=task AND b.stage IN ('Confirmed','Preparing') FOR UPDATE OF b;
    IF NOT FOUND THEN RETURN false; END IF;
    SELECT a.role_code INTO current_role_code FROM public.staff_access a
        JOIN public.venue_staff s ON s.tenant_id=a.tenant_id AND s.id=a.staff_id
        JOIN public.tenants t ON t.id=a.tenant_id
        WHERE a.staff_id=person AND a.tenant_id=business AND a.generation=version_id
          AND a.encoded IS NOT NULL AND s.active AND t.active FOR SHARE OF a;
    IF NOT FOUND THEN RETURN false; END IF;
    UPDATE public.booking_tasks k SET done=true WHERE k.tenant_id=business AND k.id=task AND NOT k.done
        AND (EXISTS(SELECT FROM public.role_permissions p WHERE p.role_code=current_role_code
            AND (p.permission_code='tasks.team' OR (p.permission_code='tasks.own' AND k.staff_id=person)))
        OR EXISTS(SELECT FROM public.business_roles c WHERE c.tenant_id=business AND c.code=current_role_code
            AND (c.team OR k.staff_id=person)));
    IF NOT FOUND THEN RETURN false; END IF;
    INSERT INTO public.task_events(tenant_id,task_id,actor,actor_label,done)
        SELECT business,task,person,s.name,true FROM public.venue_staff s WHERE s.tenant_id=business AND s.id=person;
    RETURN true;
END $$;



REVOKE ALL ON FUNCTION public.audit_owner_task(),public.audit_role_edit(),public.role_flags(public.business_roles) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT SELECT ON role_edits,task_events TO aavsar_runtime;
GRANT UPDATE(team,stock,collections,archived) ON business_roles TO aavsar_runtime;
    END IF;
END $$;
