/**
 * Verify the slot save round-trip: edit the llama.cpp (custom:<uuid>) slot's
 * base URL, save, then read it back through the wire.
 * Usage: node scripts/parity-captures/debug-providers-save.mjs <workspace>
 */

import { chromium } from "playwright";
import { spawn } from "node:child_process";
import path from "node:path";

const workspace = process.argv[2] ?? "/tmp/mokun-e2e-save";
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
      console.log(`[save] backend port=${ready.port}`);
    } catch {
      // keep waiting
    }
  }
});
child.stderr.on("data", () => {});

await new Promise((resolve) => setTimeout(resolve, 8000));
if (!ready) {
  console.error("[save] backend never became ready");
  process.exit(1);
}

const URL = `http://localhost:1420/?parity=1&real=1&port=${ready.port}&token=${ready.token}`;
const browser = await chromium.launch({ args: ["--disable-web-security"] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1003 } });
await page.goto(URL, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2500);

await page
  .getByRole("button", { name: /^Customize/ })
  .first()
  .click();
await page.getByRole("menuitem", { name: "Providers", exact: true }).click();
await page.waitForTimeout(1200);
await page.locator("button[aria-label*='llama.cpp']").first().click();
await page.waitForTimeout(1000);

const field = page.locator("[aria-label='Base URL']");
await field.fill("http://127.0.0.1:9999/v1");
await page.locator("[aria-label='Save provider settings']").click();
await page.waitForTimeout(1500);

const saved = await page.evaluate(
  async ({ p, t }) => {
    const res = await fetch(`http://127.0.0.1:${p}/api/action`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-mokun-token": t },
      body: JSON.stringify({ id: "verify-slot", method: "getSettings", params: {} })
    });
    const body = await res.json();
    const slot = (body.result?.customProviders ?? []).find((s) => s.name === "llama.cpp");
    return slot?.baseUrl ?? null;
  },
  { p: String(ready.port), t: ready.token }
);
console.log("[save] slot base URL persisted:", saved);

await browser.close();
child.kill("SIGTERM");
console.log("[save] done");
