-- Like V36, evaluate the STABLE permission for this statement's identity once.
-- Tenant checks still apply separately to every row read or written.
ALTER POLICY manage_venues ON public.venues
    USING (tenant_id = public.aavsar_tenant_id() AND (SELECT public.can_manage_venues()))
    WITH CHECK (tenant_id = public.aavsar_tenant_id() AND (SELECT public.can_manage_venues()));
ALTER POLICY manage_halls ON public.halls
    USING (tenant_id = public.aavsar_tenant_id() AND (SELECT public.can_manage_venues()))
    WITH CHECK (tenant_id = public.aavsar_tenant_id() AND (SELECT public.can_manage_venues()));
