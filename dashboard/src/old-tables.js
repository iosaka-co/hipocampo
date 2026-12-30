// Until 2.1.0 the tables, indexes, sequences, constraints and the function were called knowledge_*. This gives
// them their new names at start and after restoring an older backup. It is a single statement: all or nothing.
// Rows and vectors stay where they are. Views keep the old table names working (a backup script may use them)
// and make 2.0.0 stop with an error in this database, instead of creating empty tables beside the real ones.
// Undo: deploy/undo-2.1.0.sql. Views and this file leave in 3.0.0.
// The dashboard has the same file (each image only holds its own folder); old-tables.test.js compares them.
export const RENAME_OLD_TABLES = `DO $$
DECLARE r record; new_name text;
BEGIN
  PERFORM set_config('lock_timeout', '60s', true);
  FOR r IN SELECT relname, relkind FROM pg_class WHERE relnamespace = 'public'::regnamespace
    AND relkind IN ('r', 'i', 'S') AND relname ~ '^(idx_)?knowledge_' ORDER BY relkind = 'r' DESC, relname
  LOOP
    new_name := regexp_replace(r.relname, '^(idx_)?knowledge_', '\\1hipocampo_');
    EXECUTE format('ALTER %s public.%I RENAME TO %I', CASE r.relkind WHEN 'r' THEN 'TABLE' WHEN 'i' THEN 'INDEX' ELSE 'SEQUENCE' END, r.relname, new_name);
    IF r.relkind = 'r' THEN EXECUTE format('CREATE VIEW public.%I AS SELECT * FROM public.%I', r.relname, new_name); END IF;
    IF r.relname = 'knowledge_entries' THEN ALTER TABLE public.hipocampo_entries ALTER COLUMN type SET DEFAULT 'fato'; END IF;
  END LOOP;
  FOR r IN SELECT conname, conrelid::regclass AS tab FROM pg_constraint
    WHERE connamespace = 'public'::regnamespace AND conrelid <> 0 AND conname ~ '^knowledge_'
  LOOP
    EXECUTE format('ALTER TABLE %s RENAME CONSTRAINT %I TO %I', r.tab, r.conname, regexp_replace(r.conname, '^knowledge_', 'hipocampo_'));
  END LOOP;
  IF to_regprocedure('public.knowledge_fold(text)') IS NOT NULL THEN
    ALTER FUNCTION public.knowledge_fold(text) RENAME TO hipocampo_fold;
  END IF;
END $$;`;
