-- Run once with psql as the local administrator after all migrations (currently V37).
\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
    IF current_database() <> 'aavsar_db' THEN
        RAISE EXCEPTION 'Expected aavsar_db';
    END IF;
END $$;

-- Fail if the cluster already has a role with this name.
CREATE ROLE aavsar_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOINHERIT NOREPLICATION NOBYPASSRLS;
GRANT CONNECT ON DATABASE aavsar_db TO aavsar_runtime;
GRANT USAGE ON SCHEMA public TO aavsar_runtime;
GRANT UPDATE(stage) ON bookings TO aavsar_runtime;
GRANT SELECT, INSERT(booking_id,stage) ON booking_history TO aavsar_runtime;
GRANT SELECT, INSERT(booking_id,title,assignee), UPDATE(done) ON booking_tasks TO aavsar_runtime;
GRANT SELECT, INSERT(name,quantity) ON stock_items TO aavsar_runtime;
GRANT SELECT, INSERT(item_id,reference,quantity) ON stock_receipts TO aavsar_runtime;
GRANT UPDATE(category,unit,minimum,unit_cost) ON stock_items TO aavsar_runtime;
GRANT SELECT, INSERT(name,contact) ON stock_suppliers TO aavsar_runtime;
GRANT INSERT(supplier_id,purchase_cost) ON stock_receipts TO aavsar_runtime;
GRANT SELECT, INSERT(booking_id,item_id,kind,quantity,previous) ON stock_recoveries TO aavsar_runtime;
GRANT SELECT, INSERT(name,job,phone), UPDATE(name,job,phone,active) ON venue_staff TO aavsar_runtime;
GRANT INSERT(staff_id,due_on), UPDATE(staff_id,due_on,assignee) ON booking_tasks TO aavsar_runtime;
GRANT EXECUTE ON FUNCTION public.manage_staff_access(uuid,text), public.activate_staff(text,text),
    public.staff_login(text), public.employee_home(uuid,uuid,uuid), public.employee_finish(uuid,uuid,uuid,uuid)
    TO aavsar_runtime;
GRANT EXECUTE ON FUNCTION public.staff_roles(),public.set_staff_role(uuid,text,text),
    public.employee_workspace(uuid,uuid,uuid) TO aavsar_runtime;
GRANT SELECT ON staff_role_history TO aavsar_runtime;
GRANT SELECT ON role_edits,task_events TO aavsar_runtime;
GRANT UPDATE(team,stock,collections,archived,bookings,quotations) ON business_roles TO aavsar_runtime;
GRANT UPDATE(manage_stages) ON business_roles TO aavsar_runtime;
GRANT EXECUTE ON FUNCTION public.employee_advance(uuid,uuid,uuid,uuid,text) TO aavsar_runtime;
GRANT SELECT,INSERT,UPDATE(stop_before,changed_by,changed_at) ON operating_expenses TO aavsar_runtime;
GRANT SELECT,INSERT ON event_expenses TO aavsar_runtime;
GRANT SELECT,INSERT ON business_roles TO aavsar_runtime;
GRANT SELECT ON staff_session_events TO aavsar_runtime;
GRANT EXECUTE ON FUNCTION public.record_staff_login(uuid,uuid,uuid),public.end_staff_sessions(uuid) TO aavsar_runtime;
GRANT UPDATE(direct_cost,cost_revision) ON bookings TO aavsar_runtime;
GRANT UPDATE(quantity) ON stock_items TO aavsar_runtime;
GRANT SELECT, INSERT(booking_id,item_id,quantity), UPDATE(quantity,issued_at,returned,damaged,missing,consumed,settled_at,released_at) ON booking_stock TO aavsar_runtime;
GRANT SELECT, INSERT(quote_id,request_id,sequence_no,received_on,method,reference,amount,balance_after)
    ON payments TO aavsar_runtime;
GRANT SELECT, INSERT(enquiry_id,revision,currency,snapshot,standard_total,offered_total,terms,internal_note),
    UPDATE(accepted_at) ON quotations TO aavsar_runtime;
GRANT SELECT, INSERT(enquiry_id,event_name,guests,starts,ends), UPDATE(cancelled_at) ON bookings TO aavsar_runtime;
GRANT SELECT, INSERT(booking_id,hall_id,starts,ends), UPDATE(released) ON booking_spaces TO aavsar_runtime;
GRANT SELECT, INSERT(name,phone,email), UPDATE(name,phone,email) ON customers TO aavsar_runtime;
GRANT SELECT, INSERT(customer_id,event_name,start_date,end_date,guests,source,status,follow_up,notes),
    UPDATE(event_name,start_date,end_date,guests,source,status,follow_up,notes) ON enquiries TO aavsar_runtime;
GRANT SELECT, INSERT(enquiry_id,hall_id), DELETE ON enquiry_spaces TO aavsar_runtime;
GRANT INSERT(space_type,facilities), UPDATE(space_type,facilities) ON halls TO aavsar_runtime;
GRANT SELECT, INSERT(hall_id,name,starts,ends,currency,rate), UPDATE(name,starts,ends,rate,active) ON hall_slots TO aavsar_runtime;
GRANT SELECT, INSERT(slot_id,name,inclusions,total), UPDATE(name,inclusions,total,active) ON rental_packages TO aavsar_runtime;
GRANT SELECT, INSERT(name,address), UPDATE(name,address) ON public.venues TO aavsar_runtime;
GRANT SELECT, INSERT(venue_id,name,capacity), UPDATE(name,capacity,active) ON public.halls TO aavsar_runtime;
GRANT SELECT ON public.tenants, public.app_users, public.tenant_memberships,
    public.roles, public.permissions, public.role_permissions TO aavsar_runtime;
GRANT EXECUTE ON FUNCTION public.aavsar_user_id(), public.aavsar_tenant_id() TO aavsar_runtime;
GRANT EXECUTE ON FUNCTION public.issue_owner_login(text,bytea,text), public.consume_owner_login(text,bytea) TO aavsar_runtime;
GRANT SELECT ON public.owner_auth_history TO aavsar_runtime;
GRANT EXECUTE ON FUNCTION public.record_owner_event(uuid,uuid,text,text) TO aavsar_runtime;
GRANT EXECUTE ON FUNCTION public.owner_version(uuid,uuid), public.issue_owner_reset(text,bytea,text), public.finish_owner_reset(text,bytea,text) TO aavsar_runtime;
GRANT EXECUTE ON FUNCTION public.website_issue(text,text,bytea,text), public.website_verify(text,bytea,text) TO aavsar_runtime;
GRANT EXECUTE ON FUNCTION public.request_owner(text,text), public.activate_owner(text,text),
    public.owner_login(text) TO aavsar_runtime;

SET LOCAL ROLE aavsar_runtime;
DO $$
BEGIN
    IF NOT row_security_active('public.tenants')
       OR NOT row_security_active('public.tenant_memberships')
       OR NOT row_security_active('public.app_users')
       OR EXISTS (SELECT FROM public.tenants)
       OR EXISTS (SELECT FROM public.tenant_memberships)
       OR EXISTS (SELECT FROM public.app_users) THEN
        RAISE EXCEPTION 'Tenant isolation check failed';
    END IF;
END $$;
RESET ROLE;
SET LOCAL password_encryption = 'scram-sha-256';
\echo Choose a NEW password for aavsar_runtime. Enter it twice.
\password aavsar_runtime
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_authid
                   WHERE rolname = 'aavsar_runtime' AND rolpassword IS NOT NULL) THEN
        RAISE EXCEPTION 'Password missing';
    END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.subscription_open(uuid), public.subscription_state(public.tenants) TO aavsar_runtime;
GRANT EXECUTE ON FUNCTION public.plan_catalog(), public.request_plan(uuid) TO aavsar_runtime;
GRANT EXECUTE ON FUNCTION public.owner_subscription_history() TO aavsar_runtime;
COMMIT;
