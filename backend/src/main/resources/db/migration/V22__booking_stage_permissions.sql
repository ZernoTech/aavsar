ALTER TABLE business_roles ADD manage_stages boolean NOT NULL DEFAULT false,
    ADD CHECK(NOT manage_stages OR bookings);
ALTER TABLE booking_history ADD staff_actor uuid,
    ADD FOREIGN KEY(tenant_id,staff_actor) REFERENCES venue_staff(tenant_id,id);

CREATE OR REPLACE FUNCTION public.role_flags(r public.business_roles) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
    SELECT CASE WHEN r.archived THEN 'Archived' ELSE concat_ws(', ',
        CASE WHEN r.team THEN 'Team tasks' ELSE 'Own tasks' END,
        CASE WHEN r.stock THEN 'Stock' END, CASE WHEN r.collections THEN 'Collections' END,
        CASE WHEN r.bookings THEN 'Active bookings' END, CASE WHEN r.quotations THEN 'Quotation totals' END,
        CASE WHEN r.manage_stages THEN 'Manage booking stages' END) END
$$;

CREATE OR REPLACE FUNCTION public.audit_role_edit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    IF OLD.archived OR (NEW.team,NEW.stock,NEW.collections,NEW.archived,NEW.bookings,NEW.quotations,NEW.manage_stages)
        =(OLD.team,OLD.stock,OLD.collections,OLD.archived,OLD.bookings,OLD.quotations,OLD.manage_stages) THEN RETURN NULL; END IF;
    IF NEW.archived AND EXISTS (SELECT FROM public.staff_access
        WHERE tenant_id=OLD.tenant_id AND custom_code=OLD.code) THEN RETURN NULL; END IF;
    NEW.revision:=OLD.revision+1;
    INSERT INTO public.role_edits(tenant_id,code,revision,actor,before_flags,after_flags)
    VALUES(OLD.tenant_id,OLD.code,NEW.revision,public.aavsar_user_id(),public.role_flags(OLD),public.role_flags(NEW));
    UPDATE public.staff_access SET generation=gen_random_uuid()
        WHERE tenant_id=OLD.tenant_id AND custom_code=OLD.code;
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.employee_workspace(person uuid,business uuid,version_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    SELECT json_build_object('id',s.id,'name',s.name,'business_name',t.name,'role_code',a.role_code,'role_name',c.name,'team','tasks.team'=ANY(p.grants),
        'manage_stages',coalesce(c.manage_stages AND c.bookings AND NOT c.archived,false),
        'bookings',CASE WHEN c.bookings AND NOT c.archived THEN coalesce((
            SELECT json_agg(x ORDER BY x.starts,x.id) FROM (
                SELECT b.id,b.event_name,b.guests,b.stage,
                    CASE WHEN c.manage_stages AND b.stage='Preparing' THEN
                        EXISTS(SELECT FROM public.booking_tasks k WHERE k.tenant_id=business AND k.booking_id=b.id AND NOT k.done)
                        OR EXISTS(SELECT FROM public.booking_stock s WHERE s.tenant_id=business AND s.booking_id=b.id
                            AND s.issued_at IS NULL AND s.released_at IS NULL)
                    END AS blocked,
                    to_char(b.starts,'YYYY-MM-DD HH24:MI') AS starts,
                    to_char(b.ends,'YYYY-MM-DD HH24:MI') AS ends,
                    (SELECT string_agg(v.name || ' / ' || h.name,', ' ORDER BY h.name)
                     FROM public.booking_spaces s
                     JOIN public.halls h ON h.id=s.hall_id AND h.tenant_id=s.tenant_id
                     JOIN public.venues v ON v.id=h.venue_id AND v.tenant_id=s.tenant_id
                     WHERE s.tenant_id=business AND s.booking_id=b.id) AS spaces
                FROM public.bookings b WHERE b.tenant_id=business
                  AND b.stage IN ('Confirmed','Preparing','In progress')
            ) x),'[]'::json) END,
        'quotations',CASE WHEN c.quotations AND NOT c.archived THEN coalesce((
            SELECT json_agg(x ORDER BY x.issued DESC,x.id) FROM (
                SELECT q.id,e.event_name,q.revision,q.currency,q.offered_total,
                    q.accepted_at IS NOT NULL AS accepted,
                    to_char(q.issued_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI') AS issued
                FROM public.quotations q JOIN public.enquiries e ON e.tenant_id=q.tenant_id AND e.id=q.enquiry_id
                WHERE q.tenant_id=business AND NOT EXISTS (
                    SELECT FROM public.quotations newer WHERE newer.tenant_id=business
                    AND newer.enquiry_id=q.enquiry_id AND newer.revision>q.revision)
                ORDER BY q.issued_at DESC,q.id LIMIT 50
            ) x),'[]'::json) END,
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



CREATE FUNCTION public.employee_advance(person uuid,business uuid,version_id uuid,event_id uuid,target text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE previous text;
BEGIN
    previous:=CASE target WHEN 'Preparing' THEN 'Confirmed' WHEN 'In progress' THEN 'Preparing'
        WHEN 'Completed' THEN 'In progress' END;
    IF previous IS NULL THEN RETURN false; END IF;

    -- Serialize against owner changes, task completion and inventory operations.
    PERFORM FROM public.bookings b WHERE b.tenant_id=business AND b.id=event_id
        AND b.stage=previous AND b.cancelled_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM FROM public.staff_access a
        JOIN public.venue_staff s ON s.tenant_id=a.tenant_id AND s.id=a.staff_id
        JOIN public.tenants t ON t.id=a.tenant_id
        JOIN public.business_roles c ON c.tenant_id=a.tenant_id AND c.code=a.custom_code
        WHERE a.tenant_id=business AND a.staff_id=person AND a.generation=version_id
          AND a.encoded IS NOT NULL AND s.active AND t.active
          AND c.bookings AND c.manage_stages AND NOT c.archived FOR SHARE OF a;
    IF NOT FOUND THEN RETURN false; END IF;

    IF target='In progress' AND (
        EXISTS(SELECT FROM public.booking_tasks WHERE tenant_id=business AND booking_id=event_id AND NOT done)
        OR EXISTS(SELECT FROM public.booking_stock WHERE tenant_id=business AND booking_id=event_id
            AND issued_at IS NULL AND released_at IS NULL)
    ) THEN RETURN false; END IF;
    UPDATE public.bookings SET stage=target WHERE tenant_id=business AND id=event_id;
    INSERT INTO public.booking_history(tenant_id,booking_id,stage,changed_by,staff_actor)
        VALUES(business,event_id,target,NULL,person);
    RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.employee_advance(uuid,uuid,uuid,uuid,text) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
        GRANT UPDATE(manage_stages) ON business_roles TO aavsar_runtime;
GRANT EXECUTE ON FUNCTION public.employee_advance(uuid,uuid,uuid,uuid,text) TO aavsar_runtime;
    END IF;
END $$;
