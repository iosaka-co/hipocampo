// Until 2.0.0 everything here was called "knowledge". The old MCP tool names and REST routes still work,
// so agents connected before the upgrade keep going. They leave in 3.0.0, once the log shows no use.
const OLD_TOOL = /^knowledge_(?=\w)/;
const OLD_ROUTE = /^\/api\/knowledge(?=[/?]|$)/i;

export function createOldNames(log = console.log) {
  const lastDay = new Map(); // One line per name and day, enough to know who still uses it.
  const note = (name, now) => {
    const day = new Date().toISOString().slice(0, 10);
    if (lastDay.get(name) === day) return;
    lastDay.set(name, day);
    log(`Old name still in use: ${name} (now ${now}).`);
  };
  return {
    // Express middleware, before the routes.
    route(req, _res, next) {
      if (OLD_ROUTE.test(req.url)) {
        req.url = req.url.replace(OLD_ROUTE, "/api/hipocampo");
        note("/api/knowledge", "/api/hipocampo");
      }
      next();
    },
    // JSON-RPC body of /mcp, one message or a batch. tools/list only shows the new names. Only names in
    // `tools` are logged: the rest is whatever the client typed.
    mcp(body, tools) {
      const rename = (message) => {
        const name = message?.params?.name;
        if (message?.method !== "tools/call" || typeof name !== "string" || !OLD_TOOL.test(name)) return message;
        const now = name.replace(OLD_TOOL, "hipocampo_");
        if (!Object.hasOwn(tools, now)) return message;
        note(name, now);
        return { ...message, params: { ...message.params, name: now } };
      };
      return Array.isArray(body) ? body.map(rename) : rename(body);
    },
  };
}
