-- The source cluster must be the local -BackupOnly test. The identities are inert.
DO $$
BEGIN
    IF current_database() <> 'aavsar_db' OR current_user <> 'postgres'
       OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()=5432
       OR replace(current_setting('data_directory'),chr(92),'/') !~ '/target/qa-[a-f0-9]{32}/data$'
       OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_test_reader')
       OR (SELECT count(*) FROM public.tenants) <> 2 OR (SELECT count(*) FROM public.bookings) <> 12000
       OR EXISTS (SELECT FROM public.owner_credentials) OR EXISTS (SELECT FROM public.venue_staff) THEN
        RAISE EXCEPTION 'Expected the disposable two-venue backup fixture';
    END IF;
END $$;

INSERT INTO public.owner_credentials(user_id,tenant_id,password_hash)
SELECT user_id,tenant_id,'fixture-only' FROM public.tenant_memberships WHERE role_code='OWNER';
INSERT INTO public.owner_resets(account,proof)
SELECT user_id,sha256(uuid_send(gen_random_uuid())) FROM public.owner_credentials;
INSERT INTO public.owner_login_codes(account,proof,version)
SELECT user_id,sha256(uuid_send(gen_random_uuid())),session_version FROM public.owner_credentials;
INSERT INTO public.venue_staff(tenant_id,name,job)
SELECT t.id,s.name,'Setup' FROM public.tenants t CROSS JOIN (VALUES ('Active'),('Invited')) s(name);
INSERT INTO public.staff_access(tenant_id,staff_id,encoded,digest,expires)
SELECT tenant_id,id,CASE WHEN name='Active' THEN 'fixture-only' END,
       CASE WHEN name='Invited' THEN sha256(uuid_send(gen_random_uuid())) END,
       CASE WHEN name='Invited' THEN now()+interval '1 day' END
FROM public.venue_staff;
