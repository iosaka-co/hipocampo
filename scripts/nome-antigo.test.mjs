// The project was called "knowledge" until 2.0.0, and its tables until 2.1.0. The old name may stay only
// where it is still accepted or being replaced; anywhere else it was forgotten.
// Run: node --test scripts/nome-antigo.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
// Files whose job is the old name, and font licenses, where it is the English word.
const FREE = /^(app\/src\/old-(names|tables)(\.test)?\.js|dashboard\/src\/old-tables\.js|deploy\/undo-2\.1\.0\.sql|integrations\/claude-code\/(install|hipocampo-lib|hooks\.test)\.mjs|scripts\/nome-antigo\.test\.mjs|.*OFL.*)$/;
const ALLOWED = [
  /\bknowledge: "fato"/g, // memory type of the first versions
  /process\.env\.KNOWLEDGE_\w+|\$\{KNOWLEDGE_\w+:-\}/g, // old variables, still read
];
const forgotten = (line) => !/\b2\.[01]\.0\b/.test(line) // a line that explains the old name says when it changed
  && /knowledge/i.test(ALLOWED.reduce((rest, pattern) => rest.replace(pattern, ""), line));

test("the old name is caught, and only where it does not belong", () => {
  for (const line of ["use knowledge_search", "MCP `knowledge`", "KNOWLEDGE_URL=x", "/api/knowledge/1", "const Knowledge = 1", "SELECT * FROM knowledge_entries", "postgres:5432/knowledge"]) assert.ok(forgotten(line), line);
  for (const line of ["SELECT * FROM hipocampo_entries", "knowledge_entries: its name before 2.1.0", "hipocampo_search"]) assert.ok(!forgotten(line), line);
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
