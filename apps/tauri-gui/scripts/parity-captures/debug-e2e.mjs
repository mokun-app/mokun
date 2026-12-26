/**
 * Debug pass — boots the real UI against a real backend and introspects the
 * session catalog path (backend listSessions vs what the UI renders).
 * Usage: node scripts/parity-captures/debug-e2e.mjs <workspace>
 */

import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

const workspace = process.argv[2] ?? "/tmp/mokun-e2e-dbg";
execFileSync("mkdir", ["-p", workspace]);
const repoRoot = path.resolve(import.meta.dirname, "../../../..");

const child = spawn(
  "node",
  [
    path.join(repoRoot, "packages/host/dist/bin.js"),
    "gui",
    "run",
    "--workspace",
    workspace,
    "--port",
    "0"
  ],
  {
    cwd: repoRoot,
    env: { ...process.env, MOKUN_INERT: "1", MOKUN_WS_QUERY_TOKEN: "1" },
    stdio: ["ignore", "pipe", "pipe"]
  }
);

let ready = null;
const chunks = [];
child.stdout.on("data", (d) => {
  chunks.push(d);
  const text = chunks.join("");
  const nl = text.indexOf("\n");
  if (ready === null && nl >= 0) {
    try {
      ready = JSON.parse(text.slice(0, nl));
      console.log(`[dbg] backend port=${ready.port}`);
    } catch {
      // keep waiting for the ready line
    }
  }
});
child.stderr.on("data", () => {});

await new Promise((resolve) => setTimeout(resolve, 8000));
if (!ready) {
  console.error("[dbg] backend never became ready");
  process.exit(1);
}

const URL = `http://localhost:1420/?parity=1&real=1&port=${ready.port}&token=${ready.token}`;
const browser = await chromium.launch({ args: ["--disable-web-security"] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1003 } });
await page.goto(URL, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2500);

// What the backend serves right now.
const wire = await page.evaluate(
  async ({ p, t }) => {
    const call = async (method, params) => {
      const res = await fetch(`http://127.0.0.1:${p}/api/action`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-mokun-token": t },
        body: JSON.stringify({ id: "dbg", method, params })
      });
      const body = await res.json();
      return body.result ?? { error: body.error };
    };
    const sessions = await call("listSessions", {});
    const state = await fetch(`http://127.0.0.1:${p}/api/state`, {
      headers: { "x-mokun-token": t }
    }).then((r) => r.json());
    return {
      sessionCount: sessions?.sessions?.length ?? null,
      firstSession: sessions?.sessions?.[0] ?? null,
      stateSessionId: state?.sessionId ?? null,
      stateMessageCount: Array.isArray(state?.messages) ? state.messages.length : null
    };
  },
  { p: String(ready.port), t: ready.token }
);
console.log("[dbg] wire:", JSON.stringify(wire));

console.log("[dbg] ui rows:", await page.locator("ul[aria-label=Sessions] li").count());
console.log("[dbg] ui empty state:", await page.getByText("No sessions yet").count());

// Click New chat, then re-introspect.
await page.getByRole("button", { name: "New chat", exact: true }).first().click();
await page.waitForTimeout(1800);
const wire2 = await page.evaluate(
  async ({ p, t }) => {
    const res = await fetch(`http://127.0.0.1:${p}/api/action`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-mokun-token": t },
      body: JSON.stringify({ id: "dbg2", method: "listSessions", params: {} })
    });
    const body = await res.json();
    return JSON.stringify({ count: body.result?.sessions?.length ?? null });
  },
  { p: String(ready.port), t: ready.token }
);
console.log("[dbg] wire after create:", wire2);
console.log(
  "[dbg] ui rows after create:",
  await page.locator("ul[aria-label=Sessions] li").count()
);
console.log("[dbg] untitled:", await page.getByText("Untitled chat").count());
await page.screenshot({ path: "/tmp/e2e-dbg.png" });

await browser.close();
child.kill("SIGTERM");
console.log("[dbg] done");
