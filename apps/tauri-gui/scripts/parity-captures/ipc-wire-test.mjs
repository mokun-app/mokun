/**
 * E2E wire test — drives the REAL gui-server IPC over HTTP exactly as the
 * Tauri webview does: authenticated JSON actions for every method the UI
 * calls. Verifies each returns ok with the shape the client's readers expect.
 *
 * Usage: node scripts/parity-captures/ipc-wire-test.mjs <port> <token>
 */

const [, , portArg, tokenArg] = process.argv;
const PORT = Number(portArg);
const TOKEN = tokenArg;
const BASE = `http://127.0.0.1:${PORT}`;

let failures = 0;
const results = [];

async function call(method, params = {}) {
  const res = await fetch(`${BASE}/api/action`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-mokun-token": TOKEN },
    body: JSON.stringify({ id: `wire-${method}-${Date.now()}`, method, params })
  });
  if (!res.ok) return { error: { code: res.status, message: `HTTP ${res.status}` } };
  return res.json();
}

async function check(label, method, params, validate) {
  const body = await call(method, params);
  if (body.error) {
    failures += 1;
    results.push(`FAIL ${label} — envelope error ${body.error.code}: ${body.error.message}`);
    return null;
  }
  const problem = validate(body.result);
  if (problem) {
    failures += 1;
    results.push(`FAIL ${label} — ${problem}`);
    return null;
  }
  results.push(`ok   ${label}`);
  return body.result;
}

const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

// ── Sessions ────────────────────────────────────────────────────────────────
const created = await check(
  "createSession",
  "createSession",
  {},
  (r) => (isRecord(r) && typeof r.sessionId === "string" && r.sessionId.length > 0 ? null : "missing sessionId")
);
const sessionId = created?.sessionId;

await check("listSessions", "listSessions", {}, (r) =>
  isRecord(r) && Array.isArray(r.sessions) ? null : "missing sessions array"
);

await check("switchSession", "switchSession", { id: sessionId }, (r) =>
  isRecord(r) && r.success === true ? null : "expected success"
);

// ── Providers ───────────────────────────────────────────────────────────────
await check("listProviders", "listProviders", {}, (r) => {
  if (!(isRecord(r) && Array.isArray(r.providers))) return "missing providers array";
  const first = r.providers[0];
  if (!isRecord(first) || typeof first.id !== "string" || typeof first.name !== "string")
    return "provider entry shape";
  return null;
});
await check("testConnection", "testConnection", { provider: "lm" }, (r) =>
  isRecord(r) && typeof r.success === "boolean" ? null : "missing success flag"
);

// ── Settings ────────────────────────────────────────────────────────────────
const settings = await check("getSettings", "getSettings", {}, (r) =>
  isRecord(r) ? null : "not a record"
);
await check("updateSettings", "updateSettings", { settings: { ...settings, lmStudioBaseUrl: "http://127.0.0.1:1234/v1" } }, (r) =>
  isRecord(r) && r.success === true ? null : "expected success"
);
const after = await check("getSettings(verify)", "getSettings", {}, (r) =>
  isRecord(r) && r.lmStudioBaseUrl === "http://127.0.0.1:1234/v1" ? null : "base URL did not persist"
);
void after;

// ── Composer / thinking / catalog ───────────────────────────────────────────
await check("listComposerCommands", "listComposerCommands", {}, (r) =>
  isRecord(r) ? null : "not a record"
);
await check("getThinkingVariants", "getThinkingVariants", {}, (r) => (isRecord(r) ? null : "not a record"));

// ── MCP ─────────────────────────────────────────────────────────────────────
await check("listMcpServers", "listMcpServers", {}, (r) =>
  isRecord(r) && Array.isArray(r.servers) ? null : "missing servers array"
);
await check("listMcpConnectorCatalog", "listMcpConnectorCatalog", {}, (r) =>
  isRecord(r) ? null : "not a record"
);

// ── Skills ──────────────────────────────────────────────────────────────────
await check("listSkills", "listSkills", {}, (r) =>
  isRecord(r) && Array.isArray(r.skills) ? null : "missing skills array"
);

// ── Memory ──────────────────────────────────────────────────────────────────
await check("listMemories", "listMemories", { query: "" }, (r) =>
  isRecord(r) && Array.isArray(r.memories) ? null : "missing memories array"
);

// ── Workspace inspector ─────────────────────────────────────────────────────
await check("loadWorkspaceGitChanges", "loadWorkspaceGitChanges", {}, (r) =>
  isRecord(r) && typeof r.success === "boolean" ? null : "missing success"
);
await check("listWorkspaceFiles", "listWorkspaceFiles", { path: "", depth: 4 }, (r) =>
  isRecord(r) ? null : "not a record"
);
await check("refreshWorkspaceSummary", "refreshWorkspaceSummary", {}, (r) =>
  isRecord(r) && typeof r.success === "boolean" ? null : "missing success"
);
await check("getProjectHooks", "getProjectHooks", {}, (r) => (isRecord(r) ? null : "not a record"));
await check("getDocSyncState", "getDocSyncState", {}, (r) => (isRecord(r) ? null : "not a record"));
await check("getPendingMcpProjectServers", "getPendingMcpProjectServers", {}, (r) =>
  isRecord(r) ? null : "not a record"
);

console.log(results.join("\n"));
console.log(failures === 0 ? `\nALL ${results.length} WIRE CALLS OK` : `\n${failures} FAILURES`);
process.exitCode = failures === 0 ? 0 : 1;
