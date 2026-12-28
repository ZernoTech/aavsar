ALTER TABLE public.owner_requests ADD COLUMN issued_at timestamptz,
  ADD COLUMN delivery text CHECK (delivery IN ('preview','smtp'));

CREATE FUNCTION public.platform_invitations()
RETURNS TABLE(email text,business text,source text,issued_at timestamptz,expires_at timestamptz,delivery text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT r.email,r.business,r.source,r.issued_at,r.expires_at,r.delivery
  FROM public.owner_requests r
  ORDER BY r.requested_at DESC
$$;

-- Direct invitations cannot overwrite pending applications. A resend must
-- match both fields of the existing request and never recreate a consumed one.
CREATE FUNCTION public.platform_invite(address text, company text, existing boolean, digest bytea, channel text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF existing IS NULL OR digest IS NULL OR length(digest)<>32 OR channel IS NULL
     OR EXISTS (SELECT FROM public.app_users WHERE lower(email)=address)
     THEN RETURN false; END IF;
  IF NOT existing THEN
    INSERT INTO public.owner_requests(email,business,source) VALUES(address,company,'ADMIN')
    ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  UPDATE public.owner_requests r SET code_digest=digest, expires_at=now()+interval '24 hours',
      issued_at=now(),delivery=channel
  WHERE r.email=address AND r.business=company
    AND (r.issued_at IS NULL OR r.issued_at <= now()-interval '60 seconds')
    AND NOT EXISTS (SELECT FROM public.app_users WHERE lower(email)=address);
  RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION public.platform_invitations(), public.platform_invite(text,text,boolean,bytea,text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_platform') THEN
    GRANT EXECUTE ON FUNCTION public.platform_invitations(), public.platform_invite(text,text,boolean,bytea,text) TO aavsar_platform;
  END IF;
END $$;
