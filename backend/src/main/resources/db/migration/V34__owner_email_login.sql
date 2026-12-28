CREATE TABLE public.owner_login_codes (
    account uuid PRIMARY KEY REFERENCES public.owner_credentials(user_id) ON DELETE CASCADE,
    proof bytea NOT NULL CHECK(length(proof)=32),
    version uuid NOT NULL,
    issued timestamptz NOT NULL DEFAULT now(),
    attempts int NOT NULL DEFAULT 0
);
REVOKE ALL ON public.owner_login_codes FROM PUBLIC;
CREATE FUNCTION public.issue_owner_login(address text, token_hash bytea, client_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE uid uuid;
BEGIN
    DELETE FROM public.website_send_limits WHERE started < now()-interval '1 hour';
    DELETE FROM public.owner_login_codes WHERE issued < now()-interval '5 minutes';
    INSERT INTO public.website_send_limits AS lim VALUES('login-ip:'||client_key,now(),1)
      ON CONFLICT(bucket) DO UPDATE SET sends=lim.sends+1 WHERE lim.sends<30;
    IF NOT FOUND THEN RETURN false; END IF;
    SELECT account_id INTO uid FROM public.owner_login(address);
    IF uid IS NULL THEN RETURN false; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(uid::text,34));
    IF EXISTS (SELECT FROM public.website_send_limits WHERE bucket='login-owner:'||uid::text AND sends>=5)
      THEN RETURN false; END IF;
    INSERT INTO public.owner_login_codes AS r(account,proof,version) SELECT uid,token_hash,c.session_version FROM public.owner_credentials c WHERE c.user_id=uid
      ON CONFLICT(account) DO UPDATE SET version=excluded.version, proof=excluded.proof, issued=now(), attempts=0
      WHERE r.issued <= now()-interval '60 seconds';
    IF NOT FOUND THEN RETURN false; END IF;
    INSERT INTO public.website_send_limits AS lim VALUES('login-owner:'||uid::text,now(),1)
      ON CONFLICT(bucket) DO UPDATE SET sends=lim.sends+1 WHERE lim.sends<5;
    RETURN true;
END $$;


CREATE FUNCTION public.consume_owner_login(address text, token_hash bytea)
RETURNS TABLE(owner_id uuid, tenant uuid, stamp uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE uid uuid; business uuid; expected bytea; issued_version uuid;
BEGIN
    SELECT l.account_id,l.business_id INTO uid,business FROM public.owner_login(address) l;
    IF uid IS NULL THEN RETURN; END IF;
    UPDATE public.owner_login_codes SET attempts=attempts+1
      WHERE account=uid AND attempts<5 AND issued>now()-interval '5 minutes'
      RETURNING proof,version INTO expected,issued_version;
    IF NOT FOUND OR expected IS DISTINCT FROM token_hash
        OR issued_version IS DISTINCT FROM public.owner_version(uid,business) THEN RETURN; END IF;
    DELETE FROM public.owner_login_codes WHERE account=uid;
    RETURN QUERY SELECT uid,business,issued_version;
END $$;

REVOKE ALL ON FUNCTION public.issue_owner_login(text,bytea,text), public.consume_owner_login(text,bytea) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='aavsar_runtime') THEN
    GRANT EXECUTE ON FUNCTION public.issue_owner_login(text,bytea,text), public.consume_owner_login(text,bytea) TO aavsar_runtime;
  END IF;
END $$;
