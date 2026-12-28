-- Only the browser receives the random challenge. Store no plaintext codes.
CREATE TABLE public.website_codes (
    email text PRIMARY KEY,
    business text NOT NULL CHECK(length(business) BETWEEN 1 AND 150),
    digest bytea NOT NULL CHECK(length(digest)=32),
    issued timestamptz NOT NULL DEFAULT now(),
    attempts int NOT NULL DEFAULT 0
);
CREATE TABLE public.website_send_limits (
    bucket text PRIMARY KEY, started timestamptz NOT NULL, sends integer NOT NULL
);
REVOKE ALL ON public.website_codes, public.website_send_limits FROM PUBLIC;

CREATE FUNCTION public.trial_mailbox(address text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
    SELECT CASE WHEN split_part(lower(address),'@',2) IN ('gmail.com','googlemail.com')
      THEN replace(split_part(split_part(lower(address),'@',1),'+',1),'.','') || '@gmail.com'
      ELSE lower(address) END
$$;

CREATE FUNCTION public.website_issue(address text, company text, proof bytea, client_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE mailbox text := public.trial_mailbox(address);
        key_name text;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(mailbox, 32));
    DELETE FROM public.website_codes WHERE issued < now()-interval '5 minutes';
    DELETE FROM public.website_send_limits WHERE started < now()-interval '1 hour';
    IF EXISTS (SELECT FROM public.app_users WHERE public.trial_mailbox(email)=mailbox)
       OR EXISTS (SELECT FROM public.owner_requests WHERE public.trial_mailbox(email)=mailbox
                   AND (source='ADMIN' OR expires_at>now()))
       OR EXISTS (SELECT FROM public.website_codes WHERE public.trial_mailbox(email)=mailbox
                   AND issued>now()-interval '60 seconds') THEN RETURN false; END IF;
    FOREACH key_name IN ARRAY ARRAY['mail:'||mailbox,'ip:'||client_key] LOOP
        INSERT INTO public.website_send_limits AS lim VALUES(key_name,now(),1)
        ON CONFLICT(bucket) DO UPDATE SET sends=lim.sends+1
        WHERE lim.sends < CASE WHEN key_name LIKE 'ip:%' THEN 30 ELSE 5 END;
        IF NOT FOUND THEN RETURN false; END IF;
    END LOOP;
    DELETE FROM public.website_codes WHERE public.trial_mailbox(email)=mailbox;
    INSERT INTO public.website_codes(email,business,digest) VALUES(address,company,proof);
    RETURN true;
END $$;

CREATE FUNCTION public.website_verify(address text, proof bytea, encoded text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE pending public.website_codes%ROWTYPE;
        activation text := gen_random_uuid()::text;
        mailbox text := public.trial_mailbox(address);
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(mailbox, 32));
    UPDATE public.website_codes SET attempts=attempts+1
      WHERE email=address AND attempts<5 AND issued>now()-interval '5 minutes'
      RETURNING * INTO pending;
    IF NOT FOUND OR pending.digest IS DISTINCT FROM proof THEN RETURN false; END IF;
    IF EXISTS (SELECT FROM public.app_users WHERE public.trial_mailbox(email)=mailbox)
       OR EXISTS (SELECT FROM public.owner_requests WHERE public.trial_mailbox(email)=mailbox
                  AND (source='ADMIN' OR expires_at>now())) THEN RETURN false; END IF;
    INSERT INTO public.owner_requests AS r(email,business,source,code_digest,expires_at)
      VALUES(address,pending.business,'SELF',sha256(convert_to(activation,'UTF8')),now()+interval '1 minute')
      ON CONFLICT(email) DO UPDATE SET business=excluded.business,code_digest=excluded.code_digest,
        expires_at=excluded.expires_at WHERE r.source='SELF' AND (r.expires_at IS NULL OR r.expires_at<=now());
    IF NOT FOUND THEN RETURN false; END IF;
    IF public.activate_owner(activation,encoded) IS NULL THEN RAISE EXCEPTION 'Activation failed'; END IF;
    DELETE FROM public.website_codes WHERE email=address;
    RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.trial_mailbox(text), public.website_issue(text,text,bytea,text),
    public.website_verify(text,bytea,text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
    GRANT EXECUTE ON FUNCTION public.website_issue(text,text,bytea,text),public.website_verify(text,bytea,text) TO aavsar_runtime;
  END IF;
END $$;
