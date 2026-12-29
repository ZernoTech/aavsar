-- The two STABLE owner permission checks depend on the current transaction's
-- identity, never on the row. Evaluate them as scalar subqueries for this
-- statement only. Keep the tenant predicate on every row, including writes.
ALTER POLICY business_only ON public.enquiries
    USING (tenant_id = public.aavsar_tenant_id() AND (SELECT public.can_manage_enquiries()))
    WITH CHECK (tenant_id = public.aavsar_tenant_id() AND (SELECT public.can_manage_enquiries()));
ALTER POLICY business_only ON public.customers
    USING (tenant_id = public.aavsar_tenant_id() AND (SELECT public.can_manage_enquiries()))
    WITH CHECK (tenant_id = public.aavsar_tenant_id() AND (SELECT public.can_manage_enquiries()));

-- As in V8–V10 the USING predicate also applies to inserted and updated rows.
ALTER POLICY calendar_owner ON public.bookings
    USING (tenant_id = public.aavsar_tenant_id()
           AND (SELECT public.can_manage_enquiries() AND public.can_manage_venues()));
ALTER POLICY calendar_spaces_owner ON public.booking_spaces
    USING (tenant_id = public.aavsar_tenant_id()
           AND (SELECT public.can_manage_enquiries() AND public.can_manage_venues()));
ALTER POLICY owner_quotes ON public.quotations
    USING (tenant_id = public.aavsar_tenant_id()
           AND (SELECT public.can_manage_enquiries() AND public.can_manage_venues()));
ALTER POLICY owner_payments ON public.payments
    USING (tenant_id = public.aavsar_tenant_id()
           AND (SELECT public.can_manage_enquiries() AND public.can_manage_venues()));

-- Receipt dates, enquiry instants and local event start times have different
-- business meanings. Index each by tenant and its own reporting date.
CREATE INDEX enquiries_by_creation ON public.enquiries (tenant_id, created_at);
CREATE INDEX payments_by_receipt_date ON public.payments (tenant_id, received_on);
CREATE INDEX bookings_by_start ON public.bookings (tenant_id, starts);
