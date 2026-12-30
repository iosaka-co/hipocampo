import { RENAME_OLD_TABLES } from "./old-tables.js";

// Idempotent schema. Every step only adds objects (2.1.0 also renamed them once); existing rows and vectors are never rewritten.
export async function ensureSchema(pool, { dimensions = 1024, log = console.log } = {}) {
  await pool.query(`CREATE EXTENSION IF NOT EXISTS vector;`);
  await pool.query(RENAME_OLD_TABLES);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS hipocampo_entries (
      id uuid PRIMARY KEY,
      project text NOT NULL DEFAULT 'global',
      type text NOT NULL DEFAULT 'fato',
      title text NOT NULL,
      content text NOT NULL,
      status text NOT NULL DEFAULT 'active',
      importance smallint NOT NULL DEFAULT 5 CHECK (importance BETWEEN 1 AND 10),
      source text,
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      embedding vector(${dimensions}),
      search_vector tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
        setweight(to_tsvector('simple', coalesce(content, '')), 'B') ||
        setweight(to_tsvector('simple', coalesce(project, '')), 'C') ||
        setweight(to_tsvector('simple', coalesce(type, '')), 'C')
      ) STORED,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  const dimCheck = await pool.query(`
    SELECT format_type(a.atttypid, a.atttypmod) AS column_type
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    WHERE c.relname = 'hipocampo_entries'
      AND a.attname = 'embedding'
      AND a.attnum > 0
      AND NOT a.attisdropped
    LIMIT 1;
  `);
  const columnType = dimCheck.rows?.[0]?.column_type || "";
  if (columnType && !columnType.includes(`vector(${dimensions})`)) {
    throw new Error(
      `A tabela hipocampo_entries usa ${columnType}, mas BGE-M3 precisa de vector(${dimensions}). ` +
      `Preserve a tabela e faça uma migração com reindexação dos embeddings antes de iniciar.`
    );
  }

  await pool.query(`CREATE INDEX IF NOT EXISTS idx_hipocampo_project ON hipocampo_entries(project);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_hipocampo_status ON hipocampo_entries(status);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_hipocampo_type ON hipocampo_entries(type);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_hipocampo_search_vector ON hipocampo_entries USING gin(search_vector);`);

  // 2026-10-14: a superseded memory leaves search (status 'superseded') but keeps a link to its successor.
  await pool.query(`ALTER TABLE hipocampo_entries ADD COLUMN IF NOT EXISTS superseded_by uuid REFERENCES hipocampo_entries(id) ON DELETE SET NULL;`);

  // 2026-10-20 (memória 4.0): resumo de uma linha, tags, validade e uso. Só colunas novas.
  for (const column of [
    "summary text",
    "tags text[] NOT NULL DEFAULT '{}'",
    "valid_from date",
    "verified_at timestamptz",
    "expires_at timestamptz",
    "retrieval_count integer NOT NULL DEFAULT 0",
    "last_retrieved_at timestamptz",
  ]) {
    await pool.query(`ALTER TABLE hipocampo_entries ADD COLUMN IF NOT EXISTS ${column};`);
  }

  // History of the automatic curator's nightly runs (see curator.js).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hipocampo_curator_runs (
      id bigserial PRIMARY KEY,
      started_at timestamptz NOT NULL,
      finished_at timestamptz NOT NULL DEFAULT now(),
      status text NOT NULL,
      summary jsonb NOT NULL DEFAULT '{}'::jsonb
    );
  `);

  // When each backup was made (dashboard export or deploy/backup.sh), for the "no recent backup" warning.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hipocampo_backups (
      id bigserial PRIMARY KEY,
      made_at timestamptz NOT NULL DEFAULT now(),
      source text NOT NULL,
      bytes bigint
    );
  `);

  // Accent-insensitive matching: "decisao" finds "decisão". Immutable so it can feed a stored column.
  await pool.query(`
    CREATE OR REPLACE FUNCTION hipocampo_fold(text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
    $$ SELECT lower(translate($1,
      'ÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑÝáàâãäåéèêëíìîïóòôõöúùûüçñýÿ',
      'AAAAAAEEEEIIIIOOOOOUUUUCNYaaaaaaeeeeiiiiooooouuuucnyy')) $$;
  `);

  // Passages of each memory (see chunk.js). Rebuilt automatically; safe to drop and regenerate.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hipocampo_chunks (
      entry_id uuid NOT NULL REFERENCES hipocampo_entries(id) ON DELETE CASCADE,
      chunk_index integer NOT NULL,
      heading text NOT NULL,
      content text NOT NULL,
      source_hash text NOT NULL,
      embedding vector(${dimensions}),
      search_vector tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('simple', hipocampo_fold(heading)), 'A') ||
        setweight(to_tsvector('simple', hipocampo_fold(content)), 'B')
      ) STORED,
      PRIMARY KEY (entry_id, chunk_index)
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_hipocampo_chunks_search ON hipocampo_chunks USING gin(search_vector);`);

  // 2026-11-13: words and questions each memory answers, written by the model (see keys.js).
  // Derived data, rebuilt in the background; safe to drop and regenerate.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hipocampo_keys (
      entry_id uuid PRIMARY KEY REFERENCES hipocampo_entries(id) ON DELETE CASCADE,
      content text NOT NULL,
      source_hash text NOT NULL,
      embedding vector(${dimensions}),
      search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', hipocampo_fold(content))) STORED,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_hipocampo_keys_search ON hipocampo_keys USING gin(search_vector);`);

  // 2026-11-13: what agents actually search for and which results they open afterwards,
  // the material for new evaluation questions. Queries only, never memory content.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hipocampo_search_log (
      id bigserial PRIMARY KEY,
      at timestamptz NOT NULL DEFAULT now(),
      source text NOT NULL,
      query text NOT NULL,
      project text,
      result_ids uuid[] NOT NULL DEFAULT '{}',
      top_score real,
      duration_ms integer,
      opened_ids uuid[] NOT NULL DEFAULT '{}'
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_hipocampo_search_log_at ON hipocampo_search_log(at DESC);`);
  // 2026-12-09: the caller's own project (home) of each search, to see how often agents say it.
  await pool.query(`ALTER TABLE hipocampo_search_log ADD COLUMN IF NOT EXISTS home text;`);

  log(`Banco inicializado com vector(${dimensions}) e trechos indexados.`);
}
