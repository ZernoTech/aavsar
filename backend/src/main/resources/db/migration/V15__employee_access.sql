-- Credentials are private to the functions below. A staff account belongs to one directory entry.
CREATE TABLE staff_access (
    tenant_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    handle text NOT NULL UNIQUE DEFAULT 's-' || left(replace(gen_random_uuid()::text,'-',''),12),
    digest bytea UNIQUE,
    expires timestamptz,
    encoded text,
    generation uuid NOT NULL DEFAULT gen_random_uuid(),
    PRIMARY KEY(tenant_id,staff_id),
    FOREIGN KEY(tenant_id,staff_id) REFERENCES venue_staff(tenant_id,id)
);
ALTER TABLE booking_tasks ADD completed_at timestamptz;
CREATE FUNCTION public.task_timestamp() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.done IS DISTINCT FROM OLD.done THEN
        NEW.completed_at := CASE WHEN NEW.done THEN clock_timestamp() END;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER task_time BEFORE UPDATE OF done ON booking_tasks
    FOR EACH ROW EXECUTE FUNCTION public.task_timestamp();

CREATE FUNCTION public.manage_staff_access(person uuid, action text)
RETURNS TABLE(login_id text, access_state text, code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE business uuid:=public.aavsar_tenant_id(); token text;
BEGIN
    IF NOT EXISTS(SELECT FROM public.tenant_memberships m JOIN public.app_users u ON u.id=m.user_id
        JOIN public.tenants t ON t.id=m.tenant_id WHERE m.tenant_id=business AND u.id=public.aavsar_user_id()
        AND m.role_code='OWNER' AND u.active AND m.active AND t.active) THEN RETURN; END IF;
    IF action='invite' THEN
        PERFORM FROM public.venue_staff WHERE tenant_id=business AND id=person AND active FOR UPDATE;
        IF NOT FOUND THEN RETURN; END IF;
        token:=gen_random_uuid()::text;
        INSERT INTO public.staff_access(tenant_id,staff_id,digest,expires)
            VALUES(business,person,sha256(convert_to(token,'UTF8')),now()+interval '24 hours')
            ON CONFLICT(tenant_id,staff_id) DO UPDATE SET digest=excluded.digest,
                expires=excluded.expires,encoded=NULL,generation=gen_random_uuid();
    ELSIF action='revoke' THEN
        UPDATE public.staff_access SET digest=NULL,encoded=NULL,expires=NULL,generation=gen_random_uuid()
            WHERE tenant_id=business AND staff_id=person;
    END IF;
    RETURN QUERY SELECT a.handle,CASE WHEN a.encoded IS NOT NULL THEN 'Active'
        WHEN a.expires>now() THEN 'Invited' ELSE 'Disabled' END,token
        FROM public.staff_access a WHERE a.tenant_id=business AND a.staff_id=person;
END $$;

CREATE FUNCTION public.disable_staff_access() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    IF NOT NEW.active THEN
        UPDATE public.staff_access SET encoded=NULL,digest=NULL,expires=NULL,generation=gen_random_uuid()
            WHERE tenant_id=NEW.tenant_id AND staff_id=NEW.id;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER staff_disabled AFTER UPDATE OF active ON venue_staff
    FOR EACH ROW EXECUTE FUNCTION public.disable_staff_access();

CREATE FUNCTION public.activate_staff(token text, password_hash text) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    UPDATE public.staff_access a SET encoded=password_hash,digest=NULL,expires=NULL
    WHERE a.digest=sha256(convert_to(token,'UTF8')) AND a.expires>now()
    AND EXISTS(SELECT FROM public.venue_staff s JOIN public.tenants t ON t.id=s.tenant_id
        WHERE s.id=a.staff_id AND s.tenant_id=a.tenant_id AND s.active AND t.active)
    RETURNING handle
$$;

CREATE FUNCTION public.staff_login(username text)
RETURNS TABLE(staff_id uuid,tenant_id uuid,generation uuid,encoded text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    SELECT a.staff_id,a.tenant_id,a.generation,a.encoded FROM public.staff_access a
    JOIN public.venue_staff s ON s.tenant_id=a.tenant_id AND s.id=a.staff_id
    JOIN public.tenants t ON t.id=a.tenant_id
    WHERE a.handle=lower(trim(username)) AND a.encoded IS NOT NULL AND s.active AND t.active
$$;

CREATE FUNCTION public.employee_home(person uuid,business uuid,version_id uuid)
RETURNS TABLE(id uuid,name text,business_name text,role_code text,tasks text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    SELECT s.id,s.name::text,t.name,'STAFF'::text,coalesce((
        SELECT json_agg(json_build_object('id',k.id,'title',k.title,'due',k.due_on,
            'done',k.done,'event',b.event_name,'starts',to_char(b.starts,'YYYY-MM-DD HH24:MI'),
            'ends',to_char(b.ends,'YYYY-MM-DD HH24:MI')) ORDER BY k.done,k.due_on,b.starts,k.id)::text
        FROM public.booking_tasks k JOIN public.bookings b ON b.tenant_id=k.tenant_id AND b.id=k.booking_id
        WHERE k.tenant_id=business AND k.staff_id=person AND b.stage IN ('Confirmed','Preparing')
    ),'[]')
    FROM public.staff_access a JOIN public.venue_staff s ON s.tenant_id=a.tenant_id AND s.id=a.staff_id
    JOIN public.tenants t ON t.id=a.tenant_id
    WHERE a.staff_id=person AND a.tenant_id=business AND a.generation=version_id
      AND a.encoded IS NOT NULL AND s.active AND t.active
$$;

CREATE FUNCTION public.employee_finish(person uuid,business uuid,version_id uuid,task uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    PERFORM FROM public.bookings b JOIN public.booking_tasks k ON k.booking_id=b.id AND k.tenant_id=b.tenant_id
        WHERE b.tenant_id=business AND k.id=task AND k.staff_id=person
          AND b.stage IN ('Confirmed','Preparing') FOR UPDATE OF b;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM FROM public.staff_access a JOIN public.venue_staff s ON s.tenant_id=a.tenant_id AND s.id=a.staff_id
        JOIN public.tenants t ON t.id=a.tenant_id
        WHERE a.staff_id=person AND a.tenant_id=business AND a.generation=version_id
          AND a.encoded IS NOT NULL AND s.active AND t.active FOR SHARE OF a;
    IF NOT FOUND THEN RETURN false; END IF;
    UPDATE public.booking_tasks SET done=true WHERE tenant_id=business AND id=task AND staff_id=person AND NOT done;
    RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION public.manage_staff_access(uuid,text), public.activate_staff(text,text),
    public.staff_login(text), public.employee_home(uuid,uuid,uuid), public.employee_finish(uuid,uuid,uuid,uuid),
    public.disable_staff_access(), public.task_timestamp() FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT EXECUTE ON FUNCTION public.manage_staff_access(uuid,text), public.activate_staff(text,text),
    public.staff_login(text), public.employee_home(uuid,uuid,uuid), public.employee_finish(uuid,uuid,uuid,uuid)
    TO aavsar_runtime;
    END IF;
END $$;
