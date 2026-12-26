CREATE TABLE business_roles (
    tenant_id uuid NOT NULL DEFAULT aavsar_tenant_id() REFERENCES tenants(id),
    code text NOT NULL DEFAULT gen_random_uuid()::text CHECK(code::uuid::text=code),
    name text NOT NULL CHECK(length(name) BETWEEN 2 AND 50 AND name=btrim(name)
        AND lower(name) NOT IN ('owner','staff','event manager','stock viewer','accounts viewer')),
    team boolean NOT NULL,
    stock boolean NOT NULL,
    collections boolean NOT NULL,
    created_by uuid NOT NULL DEFAULT aavsar_user_id(),
    FOREIGN KEY(tenant_id,created_by) REFERENCES tenant_memberships(tenant_id,user_id),
    PRIMARY KEY(tenant_id,code)
);
CREATE UNIQUE INDEX business_role_names ON business_roles(tenant_id,lower(name));
ALTER TABLE business_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_roles FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_roles ON business_roles FOR ALL USING (
    tenant_id=aavsar_tenant_id() AND can_manage_venues() AND can_manage_enquiries()
    AND EXISTS (SELECT FROM tenant_memberships m WHERE m.tenant_id=aavsar_tenant_id()
        AND m.user_id=aavsar_user_id() AND m.active AND m.role_code='OWNER')
);

-- Fixed codes use the existing permission matrix. Every other code must belong to this business.
ALTER TABLE staff_access DROP CONSTRAINT staff_access_role_code_check,
    DROP CONSTRAINT staff_access_role_code_fkey,
    ADD COLUMN custom_code text GENERATED ALWAYS AS (
        CASE WHEN role_code NOT IN ('STAFF','EVENT_MANAGER','STOCK_VIEWER','ACCOUNTS_VIEWER') THEN role_code END
    ) STORED;
ALTER TABLE staff_access ADD FOREIGN KEY(tenant_id,custom_code) REFERENCES business_roles(tenant_id,code);

CREATE OR REPLACE FUNCTION public.set_staff_role(person_id uuid,expected text,requested text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    IF (requested NOT IN ('STAFF','EVENT_MANAGER','STOCK_VIEWER','ACCOUNTS_VIEWER') AND NOT EXISTS (
        SELECT FROM public.business_roles c WHERE c.tenant_id=public.aavsar_tenant_id() AND c.code=requested))
        OR requested=expected OR requested IS NULL THEN RETURN false; END IF;
    UPDATE public.staff_access a SET role_code=requested
        WHERE a.tenant_id=public.aavsar_tenant_id() AND a.staff_id=person_id AND a.role_code=expected
        AND a.encoded IS NOT NULL AND EXISTS (SELECT FROM public.staff_roles() r WHERE r.person=person_id)
        AND EXISTS (SELECT FROM public.venue_staff s WHERE s.tenant_id=a.tenant_id AND s.id=a.staff_id AND s.active);
    RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION public.employee_workspace(person uuid,business uuid,version_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    SELECT json_build_object('id',s.id,'name',s.name,'business_name',t.name,'role_code',a.role_code,'role_name',c.name,'team','tasks.team'=ANY(p.grants),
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
    LEFT JOIN public.business_roles c ON c.tenant_id=a.tenant_id AND c.code=a.custom_code
    CROSS JOIN LATERAL (SELECT CASE WHEN c.code IS NULL THEN
        ARRAY(SELECT r.permission_code::text FROM public.role_permissions r WHERE r.role_code=a.role_code)
        ELSE array_remove(ARRAY['tasks.own',CASE WHEN c.team THEN 'tasks.team' END,
            CASE WHEN c.stock THEN 'inventory.summary' END,CASE WHEN c.collections THEN 'collections.summary' END],NULL)
        END AS grants) p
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
        AND (EXISTS(SELECT FROM public.role_permissions p WHERE p.role_code=current_role_code
            AND (p.permission_code='tasks.team' OR (p.permission_code='tasks.own' AND k.staff_id=person)))
        OR EXISTS(SELECT FROM public.business_roles c WHERE c.tenant_id=business AND c.code=current_role_code
            AND (c.team OR k.staff_id=person)));
    RETURN FOUND;
END $$;


DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT SELECT,INSERT ON business_roles TO aavsar_runtime;
    END IF;
END $$;
