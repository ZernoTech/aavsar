-- Only for test-local.ps1's disposable cluster, after tenant_isolation.sql setup.
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_test_reader')
       OR (SELECT count(*) FROM tenants) <> 2 OR EXISTS (SELECT FROM bookings) THEN
        RAISE EXCEPTION 'Expected a fresh test cluster';
    END IF;
END $$;

UPDATE tenant_memberships SET role_code='OWNER'
WHERE user_id='00000000-0000-0000-0000-000000000012';
INSERT INTO venues(tenant_id,name,address) SELECT id,name,'Test address' FROM tenants;
INSERT INTO halls(tenant_id,venue_id,name,capacity)
SELECT tenant_id,id,'Room ' || n,200 FROM venues CROSS JOIN generate_series(1,100) n;
INSERT INTO customers(tenant_id,name,phone) SELECT id,name,'1234567890' FROM tenants;

-- Four bookings per day per business. Include the first and last minute of
-- each local day so a UTC date filter would count the wrong enquiries.
INSERT INTO enquiries(tenant_id,customer_id,event_name,start_date,end_date,guests,source,status,created_at)
SELECT tenant_id,id,name || '-' || n,day,day,100,'Phone','Closed',
       (day + CASE WHEN n%2=0 THEN time '00:00' ELSE time '23:59' END) AT TIME ZONE 'Asia/Kolkata'
FROM customers CROSS JOIN generate_series(0,5999) n
CROSS JOIN LATERAL (SELECT date '2024-01-01' + n/4 AS day) d;

INSERT INTO bookings(tenant_id,enquiry_id,event_name,guests,starts,ends,stage,direct_cost)
SELECT tenant_id,id,event_name,guests,start_date+time '09:00',end_date+time '21:00','Closed',300
FROM enquiries;
INSERT INTO booking_spaces(tenant_id,booking_id,hall_id,starts,ends)
SELECT b.tenant_id,b.id,h.id,b.starts,b.ends FROM bookings b
JOIN halls h ON h.tenant_id=b.tenant_id AND h.name='Room ' || (1+split_part(b.event_name,'-',2)::int%4);
INSERT INTO quotations(tenant_id,enquiry_id,revision,accepted_at,currency,snapshot,standard_total,offered_total)
-- Distinct totals let the concurrent test detect a response from the wrong business.
SELECT e.tenant_id,e.id,1,e.created_at,'INR','{"items":[]}',price,price FROM enquiries e
JOIN tenants t ON t.id=e.tenant_id
CROSS JOIN LATERAL (SELECT CASE t.name WHEN 'Rose Hall' THEN 1000 ELSE 2000 END AS price) prices;
INSERT INTO payments(tenant_id,quote_id,request_id,sequence_no,received_on,recorded_by,method,reference,amount,balance_after)
SELECT q.tenant_id,q.id,gen_random_uuid(),1,e.start_date,m.user_id,'Cash','',q.offered_total,0
FROM quotations q JOIN enquiries e ON e.id=q.enquiry_id
JOIN tenant_memberships m ON m.tenant_id=q.tenant_id AND m.role_code='OWNER';
ANALYZE;
