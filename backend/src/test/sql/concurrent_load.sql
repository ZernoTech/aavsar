-- Only on test-local.ps1's isolated cluster after report_load.sql.
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_test_reader')
       OR (SELECT count(*) FROM tenants) <> 2 OR (SELECT count(*) FROM bookings) <> 12000
       OR EXISTS (SELECT FROM owner_credentials) THEN
        RAISE EXCEPTION 'Expected the disposable performance fixture';
    END IF;
END $$;

UPDATE tenants SET trial_started_at=now(), trial_ends_at=now()+interval '720 hours';

-- Alternate independent logins between businesses. Each race has its own
-- enquiries, accepted quotes and advances outside the reporting window.
INSERT INTO app_users(email)
SELECT 'load' || n || '@example.test' FROM generate_series(0,:users-1) n;
INSERT INTO tenant_memberships(tenant_id,user_id,role_code)
SELECT t.id,u.id,'OWNER' FROM generate_series(0,:users-1) n
JOIN app_users u ON u.email='load' || n || '@example.test'
JOIN tenants t ON t.name=CASE WHEN n%2=0 THEN 'Rose Hall' ELSE 'Lake Hall' END;

INSERT INTO enquiries(tenant_id,customer_id,event_name,start_date,end_date,guests,source,status,created_at)
SELECT c.tenant_id,c.id,u.email,day,day+1,100,'Phone','Negotiating','2029-04-01 10:00+05:30'
FROM app_users u JOIN tenant_memberships m ON m.user_id=u.id
JOIN customers c ON c.tenant_id=m.tenant_id
CROSS JOIN (SELECT date '2029-04-12' AS day UNION ALL SELECT date '2029-05-12' WHERE :users=50
           UNION ALL SELECT date '2029-06-12' + n FROM generate_series(0,9,3) n) dates
WHERE u.email LIKE 'load%@example.test';
INSERT INTO quotations(tenant_id,enquiry_id,revision,accepted_at,currency,snapshot,standard_total,offered_total)
SELECT tenant_id,id,1,created_at,'INR','{"items":[]}',1000,1000 FROM enquiries WHERE status='Negotiating';
INSERT INTO payments(tenant_id,quote_id,request_id,sequence_no,received_on,recorded_by,method,reference,amount,balance_after)
SELECT e.tenant_id,q.id,gen_random_uuid(),1,'2029-04-01',u.id,'Cash','',250,750
FROM quotations q JOIN enquiries e ON e.id=q.enquiry_id JOIN app_users u ON u.email=e.event_name
WHERE e.status='Negotiating';
