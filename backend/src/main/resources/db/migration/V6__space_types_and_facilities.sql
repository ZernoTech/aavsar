-- Preserve the IDs used by slots and packages, including archived halls.
ALTER TABLE halls
    ADD COLUMN space_type text NOT NULL DEFAULT 'BANQUET_HALL'
        CHECK (space_type IN ('BANQUET_HALL','LAWN','CONFERENCE_ROOM','FUNCTION_ROOM','ROOM','TERRACE','OTHER')),
    ADD COLUMN facilities text[] NOT NULL DEFAULT '{}'
        CHECK (facilities <@ ARRAY['AC','PARKING','STAGE','KITCHEN','POWER_BACKUP',
                                   'ACCESSIBLE','SOUND','WIFI','CHANGING_ROOM','WASHROOMS']::text[]);

DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'aavsar_runtime') THEN
        GRANT INSERT(space_type,facilities), UPDATE(space_type,facilities) ON halls TO aavsar_runtime;
    END IF;
END $$;
