-- Gives the database back its names from before 2.1.0, to go back to 2.0.0. Rows and vectors are not touched.
-- 1. Stop the app and the dashboard. 2. Run this file as the owner of the tables. 3. Start 2.0.0.
--   docker compose -f compose.prod.yaml exec -T postgres psql -U hipocampo -d DATABASE -v ON_ERROR_STOP=1 < deploy/undo-2.1.0.sql
-- DATABASE is the last part of DATABASE_URL in .env. It is a single statement: all or nothing.
DO $$
DECLARE r record;
BEGIN
  PERFORM set_config('lock_timeout', '60s', true);
  FOR r IN SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'v' AND relname ~ '^knowledge_'
  LOOP
    EXECUTE format('DROP VIEW public.%I', r.relname);
  END LOOP;
  FOR r IN SELECT relname, relkind FROM pg_class WHERE relnamespace = 'public'::regnamespace
    AND relkind IN ('r', 'i', 'S') AND relname ~ '^(idx_)?hipocampo_' ORDER BY relkind = 'r' DESC, relname
  LOOP
    EXECUTE format('ALTER %s public.%I RENAME TO %I', CASE r.relkind WHEN 'r' THEN 'TABLE' WHEN 'i' THEN 'INDEX' ELSE 'SEQUENCE' END,
      r.relname, regexp_replace(r.relname, '^(idx_)?hipocampo_', '\1knowledge_'));
  END LOOP;
  FOR r IN SELECT conname, conrelid::regclass AS tab FROM pg_constraint
    WHERE connamespace = 'public'::regnamespace AND conrelid <> 0 AND conname ~ '^hipocampo_'
  LOOP
    EXECUTE format('ALTER TABLE %s RENAME CONSTRAINT %I TO %I', r.tab, r.conname, regexp_replace(r.conname, '^hipocampo_', 'knowledge_'));
  END LOOP;
  IF to_regprocedure('public.hipocampo_fold(text)') IS NOT NULL THEN
    ALTER FUNCTION public.hipocampo_fold(text) RENAME TO knowledge_fold;
  END IF;
END $$;
