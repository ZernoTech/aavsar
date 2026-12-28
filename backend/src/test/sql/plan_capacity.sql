-- Run in a disposable V30 database with the fixture administrator.
BEGIN;
DO $$
DECLARE
    business uuid;
    venue uuid;
BEGIN
    INSERT INTO tenants(name,current_plan) VALUES ('Capacity test','{"spaces":2,"staff":2}') RETURNING id INTO business;
    INSERT INTO venues(tenant_id,name,address) VALUES (business,'Test','Local') RETURNING id INTO venue;
    INSERT INTO halls(tenant_id,venue_id,name,capacity) VALUES (business,venue,'A',20),(business,venue,'B',20);
    INSERT INTO venue_staff(tenant_id,name,job) VALUES (business,'A','Helper'),(business,'B','Helper');
    BEGIN
        INSERT INTO halls(tenant_id,venue_id,name,capacity) VALUES (business,venue,'C',20);
        RAISE EXCEPTION 'Extra space allowed';
    EXCEPTION WHEN SQLSTATE '23P29' THEN NULL; END;
    BEGIN
        INSERT INTO venue_staff(tenant_id,name,job) VALUES (business,'C','Helper');
        RAISE EXCEPTION 'Extra staff allowed';
    EXCEPTION WHEN SQLSTATE '23P29' THEN NULL; END;
    UPDATE halls SET active=false WHERE tenant_id=business AND name='B';
    UPDATE venue_staff SET active=false WHERE tenant_id=business AND name='B';
    INSERT INTO halls(tenant_id,venue_id,name,capacity) VALUES (business,venue,'C',20);
    INSERT INTO venue_staff(tenant_id,name,job) VALUES (business,'C','Helper');
    BEGIN
        UPDATE halls SET active=true WHERE tenant_id=business AND name='B';
        RAISE EXCEPTION 'Restore allowed while full';
    EXCEPTION WHEN SQLSTATE '23P29' THEN NULL; END;
    BEGIN
        UPDATE venue_staff SET active=true WHERE tenant_id=business AND name='B';
        RAISE EXCEPTION 'Reactivation allowed while full';
    EXCEPTION WHEN SQLSTATE '23P29' THEN NULL; END;
    UPDATE halls SET active=false WHERE tenant_id=business AND name='C';
    UPDATE venue_staff SET active=false WHERE tenant_id=business AND name='C';
    UPDATE halls SET active=true WHERE tenant_id=business AND name='B';
    UPDATE venue_staff SET active=true WHERE tenant_id=business AND name='B';
END $$;
ROLLBACK;
