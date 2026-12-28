ALTER TABLE public.owner_credentials ADD COLUMN session_version uuid NOT NULL DEFAULT gen_random_uuid();
CREATE TABLE public.owner_resets (
    account uuid PRIMARY KEY REFERENCES public.owner_credentials(user_id) ON DELETE CASCADE,
    proof bytea NOT NULL CHECK(length(proof)=32),
    issued timestamptz NOT NULL DEFAULT now(),
    attempts int NOT NULL DEFAULT 0
);
REVOKE ALL ON public.owner_resets FROM PUBLIC;

CREATE FUNCTION public.owner_version(account uuid, business uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    SELECT c.session_version FROM public.owner_credentials c
    WHERE c.user_id=account AND c.tenant_id=business
$$;

CREATE FUNCTION public.issue_owner_reset(address text, token_hash bytea, client_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE uid uuid;
BEGIN
    DELETE FROM public.website_send_limits WHERE started < now()-interval '1 hour';
    DELETE FROM public.owner_resets WHERE issued < now()-interval '5 minutes';
    INSERT INTO public.website_send_limits AS lim VALUES('reset-ip:'||client_key,now(),1)
      ON CONFLICT(bucket) DO UPDATE SET sends=lim.sends+1 WHERE lim.sends<30;
    IF NOT FOUND THEN RETURN false; END IF;
    SELECT account_id INTO uid FROM public.owner_login(address);
    IF uid IS NULL THEN RETURN false; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(uid::text,33));
    IF EXISTS (SELECT FROM public.website_send_limits WHERE bucket='reset-owner:'||uid::text AND sends>=5)
      THEN RETURN false; END IF;
    INSERT INTO public.owner_resets AS r(account,proof) VALUES(uid,token_hash)
      ON CONFLICT(account) DO UPDATE SET proof=excluded.proof, issued=now(), attempts=0
      WHERE r.issued <= now()-interval '60 seconds';
    IF NOT FOUND THEN RETURN false; END IF;
    INSERT INTO public.website_send_limits AS lim VALUES('reset-owner:'||uid::text,now(),1)
      ON CONFLICT(bucket) DO UPDATE SET sends=lim.sends+1 WHERE lim.sends<5;
    RETURN true;
END $$;

CREATE FUNCTION public.finish_owner_reset(address text, token_hash bytea, new_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE uid uuid; expected bytea;
BEGIN
    SELECT account_id INTO uid FROM public.owner_login(address);
    IF uid IS NULL THEN RETURN false; END IF;
    UPDATE public.owner_resets SET attempts=attempts+1
      WHERE account=uid AND attempts<5 AND issued>now()-interval '5 minutes'
      RETURNING proof INTO expected;
    IF NOT FOUND OR expected IS DISTINCT FROM token_hash THEN RETURN false; END IF;
    UPDATE public.owner_credentials SET password_hash=new_hash, session_version=gen_random_uuid()
      WHERE user_id=uid;
    DELETE FROM public.owner_resets WHERE account=uid;
    RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.owner_version(uuid,uuid), public.issue_owner_reset(text,bytea,text),
    public.finish_owner_reset(text,bytea,text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
    GRANT EXECUTE ON FUNCTION public.owner_version(uuid,uuid), public.issue_owner_reset(text,bytea,text),
      public.finish_owner_reset(text,bytea,text) TO aavsar_runtime;
  END IF;
END $$;
