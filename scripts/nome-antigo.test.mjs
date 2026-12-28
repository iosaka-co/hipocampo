// The project was called "knowledge" until 2.0.0. The old name may stay only in the database (it changes
// later, on its own) and where the old names are still accepted; anywhere else it was forgotten.
// Run: node --test scripts/nome-antigo.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
// Files whose job is the old name, and font licenses, where it is the English word.
const FREE = /^(app\/src\/old-names(\.test)?\.js|integrations\/claude-code\/(install|hipocampo-lib|hooks\.test)\.mjs|scripts\/nome-antigo\.test\.mjs|.*OFL.*)$/;
const ALLOWED = [
  /\bidx_knowledge_\w+|\bknowledge_(entries|chunks|keys|search_log|curator_runs|backups|fold)\w*/g, // tables, indexes, function
  /5432\/knowledge\b|POSTGRES_DB: knowledge\b|-d"?,? "?knowledge\b|dbname: knowledge\b|(database|PGDATABASE): "knowledge"/g, // database
  /DEFAULT 'knowledge'|\bknowledge: "fato"/g, // memory type of the first versions
  /process\.env\.KNOWLEDGE_\w+|\$\{KNOWLEDGE_\w+:-\}/g, // old variables, still read
];
const forgotten = (line) => !line.includes("2.0.0") // a line that explains the old name says when it changed
  && /knowledge/i.test(ALLOWED.reduce((rest, pattern) => rest.replace(pattern, ""), line));

test("the old name is caught, and only where it does not belong", () => {
  for (const line of ["use knowledge_search", "MCP `knowledge`", "KNOWLEDGE_URL=x", "/api/knowledge/1", "const Knowledge = 1"]) assert.ok(forgotten(line), line);
  for (const line of ["SELECT * FROM knowledge_entries", "CREATE INDEX idx_knowledge_entries_type", "postgres:5432/knowledge", "hipocampo_search"]) assert.ok(!forgotten(line), line);
});

test("nothing in the repository still uses the old name", () => {
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" })
    .split("\0").filter((f) => f && !FREE.test(f) && existsSync(path.join(root, f)));
  assert.ok(files.length > 50);
  const found = files.flatMap((file) => [
    ...(/knowledge/i.test(file) ? [`${file} (file name)`] : []),
    ...readFileSync(path.join(root, file), "utf8").split("\n").flatMap((line, i) => (forgotten(line) ? [`${file}:${i + 1}: ${line.trim().slice(0, 120)}`] : [])),
  ]);
  assert.deepEqual(found, []);
});
