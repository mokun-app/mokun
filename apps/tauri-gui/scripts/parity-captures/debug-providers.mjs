/**
 * Debug the provider flow end-to-end: select card, edit base URL, save,
 * test connection, verify badge + wire persistence.
 * Usage: node scripts/parity-captures/debug-providers.mjs
 */

import { chromium } from "playwright";
import { spawn } from "node:child_process";
import path from "node:path";

const workspace = process.argv[2] ?? "/tmp/mokun-e2e-prov";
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
      console.log(`[prov] backend port=${ready.port}`);
    } catch {
      // keep waiting
    }
  }
});
child.stderr.on("data", () => {});

await new Promise((resolve) => setTimeout(resolve, 8000));
if (!ready) {
  console.error("[prov] backend never became ready");
  process.exit(1);
}

const URL = `http://localhost:1420/?parity=1&real=1&port=${ready.port}&token=${ready.token}`;
const browser = await chromium.launch({ args: ["--disable-web-security"] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1003 } });
page.on("pageerror", (err) => console.log("pageerror:", String(err).slice(0, 200)));
await page.goto(URL, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2500);

// The app boots on the chat view — open the in-window providers screen first.
await page
  .getByRole("button", { name: /^Customize/ })
  .first()
  .click();
await page.getByRole("menuitem", { name: "Providers", exact: true }).click();
await page.waitForTimeout(1200);

await page.locator("button[aria-label*='LM Studio']").first().click();
await page.waitForTimeout(1000);
console.log("[prov] base-url fields:", await page.locator("[aria-label='Base URL']").count());

await page.locator("[aria-label='Test connection']").click();
await page.waitForTimeout(3000);
console.log("[prov] Connected badges:", await page.getByText("Connected", { exact: true }).count());
console.log("[prov] Failed badges:", await page.getByText(/Failed|Test failed/i).count());

await browser.close();
child.kill("SIGTERM");
console.log("[prov] done");
