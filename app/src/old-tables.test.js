import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ensureSchema } from "./schema.js";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
let PGlite = null, vector = null;
try {
  ({ PGlite } = await import("@electric-sql/pglite"));
  ({ vector } = await import("@electric-sql/pglite-pgvector"));
} catch { /* not installed: the database test is skipped */ }

test("the app and the dashboard rename with the same SQL", () => {
  assert.equal(read("./old-tables.js"), read("../../dashboard/src/old-tables.js"));
});

test("a database from before 2.1.0 gets the new names, keeps its rows, and the undo gives the old ones back", { skip: !PGlite && "PGlite não instalado" }, async () => {
  const db = new PGlite({ extensions: { vector } });
  const start = () => ensureSchema(db, { dimensions: 3, log: () => {} });
  const names = async (word) => (await db.query(`
    SELECT relkind::text AS kind, relname AS name FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE $1
    UNION ALL SELECT 'constraint', conname FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND conname LIKE $1
    UNION ALL SELECT 'function', proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE $1
    ORDER BY 1, 2`, [`%${word}%`])).rows.map((r) => `${r.kind} ${r.name}`);
  const rows = async () => (await db.query("SELECT id, title, embedding::text, updated_at::text FROM hipocampo_entries")).rows;

  await start();
  const fresh = await names("hipocampo");
  assert.deepEqual(await names("knowledge"), [], "a new install has no old name");
  await db.query("INSERT INTO hipocampo_entries (id, title, content, embedding) VALUES ('00000000-0000-4000-8000-000000000001', 'Título', 'c', '[1,2,3]')");
  const before = await rows();

  await db.exec(read("../../deploy/undo-2.1.0.sql"));
  assert.deepEqual(await names("hipocampo"), []);
  assert.deepEqual(await names("knowledge"), fresh.map((n) => n.replace("hipocampo", "knowledge")).sort());

  for (let i = 0; i < 2; i++) await start(); // the second start finds nothing to rename
  assert.deepEqual(await names("hipocampo"), fresh);
  assert.deepEqual(await rows(), before);
  const old = await names("knowledge");
  assert.equal(old.length, 6);
  assert.ok(old.every((n) => n.startsWith("v ")), "only views keep the old names");
  await db.query("INSERT INTO knowledge_backups (source, bytes) VALUES ('script', 1)");
  assert.equal((await db.query("SELECT source FROM hipocampo_backups")).rows[0].source, "script");
});
