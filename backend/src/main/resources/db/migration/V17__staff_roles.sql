INSERT INTO roles(code) VALUES ('EVENT_MANAGER'),('STOCK_VIEWER'),('ACCOUNTS_VIEWER');
INSERT INTO permissions(code) VALUES ('tasks.own'),('tasks.team'),('inventory.summary'),('collections.summary');
INSERT INTO role_permissions(role_code,permission_code) VALUES
    ('STAFF','tasks.own'),('EVENT_MANAGER','tasks.own'),('EVENT_MANAGER','tasks.team'),
    ('STOCK_VIEWER','tasks.own'),('STOCK_VIEWER','inventory.summary'),
    ('ACCOUNTS_VIEWER','tasks.own'),('ACCOUNTS_VIEWER','collections.summary');

ALTER TABLE staff_access ADD role_code text NOT NULL DEFAULT 'STAFF' REFERENCES roles(code)
    CHECK(role_code IN ('STAFF','EVENT_MANAGER','STOCK_VIEWER','ACCOUNTS_VIEWER'));

CREATE TABLE staff_role_history (
    tenant_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    actor uuid NOT NULL,
    old_role text NOT NULL,
    new_role text NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(tenant_id,staff_id) REFERENCES venue_staff(tenant_id,id),
    FOREIGN KEY(tenant_id,actor) REFERENCES tenant_memberships(tenant_id,user_id)
);
ALTER TABLE staff_role_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_role_history FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_role_history ON staff_role_history FOR SELECT
    USING(tenant_id=aavsar_tenant_id() AND can_manage_venues() AND can_manage_enquiries());

CREATE FUNCTION public.track_staff_role() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    IF NEW.encoded IS NULL THEN NEW.role_code:='STAFF'; END IF;
    IF NEW.role_code<>OLD.role_code THEN
        NEW.generation:=gen_random_uuid();
        INSERT INTO public.staff_role_history(tenant_id,staff_id,actor,old_role,new_role)
        VALUES(NEW.tenant_id,NEW.staff_id,public.aavsar_user_id(),OLD.role_code,NEW.role_code);
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER staff_role_change BEFORE UPDATE ON staff_access
    FOR EACH ROW EXECUTE FUNCTION public.track_staff_role();

CREATE FUNCTION public.staff_roles()
RETURNS TABLE(person uuid,access_role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    SELECT a.staff_id,a.role_code FROM public.staff_access a
    WHERE a.tenant_id=public.aavsar_tenant_id() AND EXISTS (
        SELECT FROM public.tenant_memberships m JOIN public.tenants t ON t.id=m.tenant_id
        JOIN public.app_users u ON m.user_id=u.id
        WHERE m.tenant_id=a.tenant_id AND m.user_id=public.aavsar_user_id()
          AND m.role_code='OWNER' AND m.active AND t.active AND u.active)
$$;

CREATE FUNCTION public.set_staff_role(person_id uuid,expected text,requested text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    IF requested NOT IN ('STAFF','EVENT_MANAGER','STOCK_VIEWER','ACCOUNTS_VIEWER')
        OR requested=expected OR requested IS NULL THEN RETURN false; END IF;
    UPDATE public.staff_access a SET role_code=requested
        WHERE a.tenant_id=public.aavsar_tenant_id() AND a.staff_id=person_id AND a.role_code=expected
        AND a.encoded IS NOT NULL AND EXISTS (SELECT FROM public.staff_roles() r WHERE r.person=person_id)
        AND EXISTS (SELECT FROM public.venue_staff s WHERE s.tenant_id=a.tenant_id AND s.id=a.staff_id AND s.active);
    RETURN FOUND;
END $$;

CREATE FUNCTION public.employee_workspace(person uuid,business uuid,version_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    SELECT json_build_object('id',s.id,'name',s.name,'business_name',t.name,'role_code',a.role_code,
        'tasks',coalesce((SELECT json_agg(json_build_object('id',k.id,'title',k.title,'due',k.due_on,
            'assignee',coalesce(worker.name,k.assignee),'done',k.done,'event',b.event_name,
            'starts',to_char(b.starts,'YYYY-MM-DD HH24:MI'),'ends',to_char(b.ends,'YYYY-MM-DD HH24:MI'))
            ORDER BY k.done,k.due_on,b.starts,k.id)
            FROM public.booking_tasks k JOIN public.bookings b ON b.tenant_id=k.tenant_id AND b.id=k.booking_id
            LEFT JOIN public.venue_staff worker ON worker.tenant_id=k.tenant_id AND worker.id=k.staff_id
            WHERE k.tenant_id=business AND b.stage IN ('Confirmed','Preparing')
              AND (k.staff_id=person OR 'tasks.team'=ANY(p.grants))),'[]'::json),
        'stock',CASE WHEN 'inventory.summary'=ANY(p.grants) THEN coalesce((
            SELECT json_agg(json_build_object('name',i.name,'unit',i.unit,'usable',i.quantity,
                'issued',(SELECT coalesce(sum(k.quantity),0) FROM public.booking_stock k
                    WHERE k.tenant_id=business AND k.item_id=i.id AND k.issued_at IS NOT NULL AND k.settled_at IS NULL))
                ORDER BY i.name) FROM public.stock_items i WHERE i.tenant_id=business),'[]'::json) END,
        'collections',CASE WHEN 'collections.summary'=ANY(p.grants) THEN coalesce((
            SELECT json_agg(x ORDER BY x.currency,x.method) FROM (
                SELECT q.currency,r.method,sum(r.amount) AS amount,count(*) AS receipts
                FROM public.payments r JOIN public.quotations q ON q.tenant_id=r.tenant_id AND q.id=r.quote_id
                WHERE r.tenant_id=business AND r.received_on BETWEEN date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date
                    AND (now() AT TIME ZONE 'Asia/Kolkata')::date GROUP BY q.currency,r.method
            ) x),'[]'::json) END
    )::text FROM public.staff_access a JOIN public.venue_staff s ON s.tenant_id=a.tenant_id AND s.id=a.staff_id
    JOIN public.tenants t ON t.id=a.tenant_id
    CROSS JOIN LATERAL (SELECT array_agg(r.permission_code) AS grants FROM public.role_permissions r
        WHERE r.role_code=a.role_code) p
    WHERE a.staff_id=person AND a.tenant_id=business AND a.generation=version_id
      AND a.encoded IS NOT NULL AND s.active AND t.active AND 'tasks.own'=ANY(p.grants)
$$;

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
        AND EXISTS(SELECT FROM public.role_permissions p WHERE p.role_code=current_role_code
            AND (p.permission_code='tasks.team' OR (p.permission_code='tasks.own' AND k.staff_id=person)));
    RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION public.track_staff_role(),public.staff_roles(),public.set_staff_role(uuid,text,text),
    public.employee_workspace(uuid,uuid,uuid) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT EXECUTE ON FUNCTION public.staff_roles(),public.set_staff_role(uuid,text,text),
    public.employee_workspace(uuid,uuid,uuid) TO aavsar_runtime;
GRANT SELECT ON staff_role_history TO aavsar_runtime;
    END IF;
END $$;
