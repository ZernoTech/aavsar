-- Run as a trusted administrator using psql on aavsar_db.
\set ON_ERROR_STOP on
\prompt 'Verified owner email: ' address
\prompt 'Business name (leave blank for a pending self-registration): ' business
BEGIN;
SELECT current_database() = 'aavsar_db' AS correct_db \gset
\if :correct_db
INSERT INTO public.owner_requests(email,business,source)
SELECT lower(btrim(:'address')), btrim(:'business'), 'ADMIN'
WHERE btrim(:'business') <> '' AND btrim(:'address') ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
AND NOT EXISTS (SELECT FROM public.app_users WHERE lower(email) = lower(btrim(:'address')))
ON CONFLICT (email) DO UPDATE SET business = excluded.business, source = 'ADMIN';
WITH secret AS MATERIALIZED (SELECT gen_random_uuid()::text AS code)
UPDATE public.owner_requests r
SET code_digest = sha256(convert_to(secret.code, 'UTF8')), expires_at = now() + interval '24 hours'
FROM secret WHERE r.email = lower(btrim(:'address'))
RETURNING r.email, r.business, r.source, secret.code, r.expires_at;
COMMIT;
\else
ROLLBACK;
\echo Wrong database. Connect to aavsar_db.
\endif
