-- Keep the V29 identifier for reconciliation, including old operator notes.
ALTER TABLE public.platform_renewals RENAME COLUMN approval_number TO legacy_approval_number;
ALTER TABLE public.platform_renewals ADD COLUMN approval_number text;

CREATE TABLE public.business_approval_series (
    business_id uuid PRIMARY KEY REFERENCES public.tenants(id),
    prefix text NOT NULL UNIQUE,
    last_serial bigint NOT NULL DEFAULT 0 CHECK (last_serial >= 0)
);
REVOKE ALL ON public.business_approval_series FROM PUBLIC;

CREATE FUNCTION public.next_approval_number(business uuid, approved timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    initials text;
    code text;
    serial_text text;
    suffix integer := 1;
BEGIN
    -- Approvals already lock this tenant. Serialize initial allocation as well.
    PERFORM 1 FROM public.tenants WHERE id=business FOR UPDATE;
    IF NOT EXISTS (SELECT FROM public.business_approval_series WHERE business_id=business) THEN
        SELECT coalesce(string_agg(upper(left(word,1)),'' ORDER BY pos),'B')
          INTO initials
          FROM public.tenants t CROSS JOIN LATERAL
            regexp_split_to_table(t.name,'[^[:alnum:]]+') WITH ORDINALITY AS words(word,pos)
          WHERE t.id=business AND word<>'';
        LOOP
            INSERT INTO public.business_approval_series(business_id,prefix)
              VALUES(business,initials || CASE WHEN suffix=1 THEN '' ELSE suffix::text END)
              ON CONFLICT(prefix) DO NOTHING;
            EXIT WHEN FOUND;
            suffix := suffix+1;
        END LOOP;
    END IF;
    UPDATE public.business_approval_series SET last_serial=last_serial+1
      WHERE business_id=business RETURNING prefix,last_serial::text INTO code,serial_text;
    RETURN code || '-' || to_char(approved AT TIME ZONE 'Asia/Kolkata','DDMMYYYY')
        || '-' || lpad(serial_text,greatest(4,length(serial_text)),'0');
END $$;
REVOKE ALL ON FUNCTION public.next_approval_number(uuid,timestamptz) FROM PUBLIC;

DO $$
DECLARE
    item record;
BEGIN
    FOR item IN SELECT approval_id,business_id,approved_at FROM public.platform_renewals
                ORDER BY approved_at,approval_id LOOP
        UPDATE public.platform_renewals
            SET approval_number=public.next_approval_number(item.business_id,item.approved_at)
            WHERE approval_id=item.approval_id;
    END LOOP;
END $$;
ALTER TABLE public.platform_renewals ALTER COLUMN approval_number SET NOT NULL,
    ADD CONSTRAINT business_approval_number_unique UNIQUE(approval_number);

CREATE FUNCTION public.assign_approval_number() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    NEW.approval_number := public.next_approval_number(NEW.business_id,NEW.approved_at);
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assign_approval_number() FROM PUBLIC;
CREATE TRIGGER generate_approval_number BEFORE INSERT ON public.platform_renewals
    FOR EACH ROW EXECUTE FUNCTION public.assign_approval_number();
