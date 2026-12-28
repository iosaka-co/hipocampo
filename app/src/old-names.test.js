import test from "node:test";
import assert from "node:assert/strict";
import { createOldNames } from "./old-names.js";
import { MCP_TEXT } from "./mcp-text.js";

const setup = () => {
  const lines = [];
  const old = createOldNames((line) => lines.push(line));
  const route = (url) => {
    const req = { url };
    let passed = 0;
    old.route(req, null, () => passed++);
    assert.equal(passed, 1);
    return req.url;
  };
  const tool = (name) => old.mcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { q: "knowledge_get" } } }, MCP_TEXT.pt.tools);
  return { lines, old, route, tool };
};

test("every tool answers by its old name too, with its arguments untouched", () => {
  const { tool } = setup();
  for (const name of Object.keys(MCP_TEXT.pt.tools)) {
    assert.match(name, /^hipocampo_/);
    assert.deepEqual(tool(name.replace("hipocampo_", "knowledge_")).params, { name, arguments: { q: "knowledge_get" } });
    assert.equal(tool(name).params.name, name);
  }
});

test("batches, other methods, unknown names and broken bodies pass through", () => {
  const { old, tool, lines } = setup();
  const T = MCP_TEXT.pt.tools;
  assert.deepEqual(old.mcp([{ method: "tools/call", params: { name: "knowledge_get" } }, { method: "ping" }], T),
    [{ method: "tools/call", params: { name: "hipocampo_get" } }, { method: "ping" }]);
  lines.length = 0;
  assert.equal(tool("knowledge_nope\nfake log line").params.name, "knowledge_nope\nfake log line");
  for (const body of [undefined, null, "x", {}, { method: "tools/call" }, { method: "tools/call", params: { name: 3 } }]) assert.deepEqual(old.mcp(body, T), body);
  assert.deepEqual(lines, []);
});

test("the old routes lead to the new ones and nothing else changes", () => {
  const { route } = setup();
  assert.equal(route("/api/knowledge"), "/api/hipocampo");
  assert.equal(route("/api/knowledge/0cf115d0/related?limit=6"), "/api/hipocampo/0cf115d0/related?limit=6");
  assert.equal(route("/api/knowledge?x=1"), "/api/hipocampo?x=1");
  for (const url of ["/api/hipocampo/1", "/api/search", "/api/knowledgebase", "/x/api/knowledge"]) assert.equal(route(url), url);
});

test("the log tells once a day which old name is still in use", () => {
  const { route, tool, lines } = setup();
  route("/api/knowledge/1"); route("/api/knowledge/2"); tool("knowledge_get"); tool("knowledge_get"); tool("hipocampo_get");
  assert.deepEqual(lines, ["Old name still in use: /api/knowledge (now /api/hipocampo).", "Old name still in use: knowledge_get (now hipocampo_get)."]);
});
