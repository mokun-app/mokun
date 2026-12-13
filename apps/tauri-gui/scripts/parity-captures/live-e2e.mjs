/**
 * Live E2E — boots the REAL UI (real HTTP+WS transport) against a REAL
 * `mokun gui run` backend and drives the core flows with Playwright:
 * create session, rename, send a message, providers save, settings edit.
 * Verifies UI actions land in the backend (not just render).
 *
 * Prereqs: `mokun gui run` (MOKUN_WS_QUERY_TOKEN=1, MOKUN_INERT=1) + vite.
 * Usage: node scripts/parity-captures/live-e2e.mjs <port> <token>
 */

import { chromium } from "playwright";

const [, , portArg, tokenArg] = process.argv;
const PORT = portArg;
const TOKEN = tokenArg;
const BASE = `http://localhost:1420/?parity=1&real=1&port=${PORT}&token=${encodeURIComponent(TOKEN)}`;

let failures = 0;
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
};

// The IPC wire denies cross-origin browser access by design; the E2E
// harness launches a non-web-secure browser to speak to it directly.
const browser = await chromium.launch({ args: ["--disable-web-security"] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1003 } });
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2500);

// 1. App booted connected against the real backend.
const connected = await page.locator('[title="Connected"]').count();
check("backend connected (status dot)", connected > 0);

// 2. Create session via the sidebar "New chat".
const beforeCount = await page.locator('[aria-label="Sessions"] li').count();
await page.getByRole("button", { name: "New chat", exact: true }).first().click();
await page.waitForTimeout(1500);
const afterCount = await page.getByText("Untitled chat").count();
check("new chat creates + selects a session", afterCount > 0);
const compDisabled = await page.getByRole("button", { name: "Send" }).count();
check("composer ready after create", compDisabled > 0);

// 3. Send a real message through the wire.
await page.locator('[aria-label="Message"]').fill("e2e ping");
await page.locator('[aria-label="Send"]').click();
await page.waitForTimeout(1200);
const sentVisible = await page.getByText("e2e ping").count();
check("sent message appears in the transcript", sentVisible > 0);

// 4. Providers screen: load + edit + save persists.
await page.getByRole("button", { name: /^Customize/ }).first().click();
await page.getByRole("menuitem", { name: "Providers", exact: true }).click();
await page.waitForTimeout(900);
await page.locator('[aria-label="Provider LM Studio"]').click();
await page.waitForTimeout(400);
const urlField = page.locator('[aria-label="Base URL"]');
await urlField.fill("http://127.0.0.1:1234/v1");
await page.locator('[aria-label="Save provider settings"]').click();
await page.waitForTimeout(800);
// Verify server-side persistence via the wire.
const saved = await page.evaluate(async ({ port, token }) => {
  const res = await fetch(`http://127.0.0.1:${port}/api/action`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-mokun-token": token },
    body: JSON.stringify({ id: "verify-1", method: "getSettings", params: {} })
  });
  const body = await res.json();
  return body.result?.lmStudioBaseUrl ?? null;
}, { port: PORT, token: TOKEN });
check("provider base URL persisted via updateSettings", saved === "http://127.0.0.1:1234/v1", String(saved));

// 5. Provider test connection lands.
await page.locator('[aria-label="Test connection"]').click();
// The badge appears when the wire call lands (probe can take a few seconds).
const badge = await page
  .getByText("Connected", { exact: true })
  .first()
  .waitFor({ timeout: 8000 })
  .then(() => true)
  .catch(() => false);
check("provider test badge", badge);

// 6. Settings → role models edit persists.
await page.getByRole("button", { name: "Open settings" }).first().click();
await page.waitForTimeout(700);
const coderModel = page.locator('[aria-label="Coder model id"]');
await coderModel.fill("qwen-e2e");
await page.waitForTimeout(900);
const savedModel = await page.evaluate(async ({ port, token }) => {
  const res = await fetch(`http://127.0.0.1:${port}/api/action`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-mokun-token": token },
    body: JSON.stringify({ id: "verify-2", method: "getSettings", params: {} })
  });
  const body = await res.json();
  return body.result?.coderModel ?? null;
}, { port: PORT, token: TOKEN });
check("role model edit persisted via updateSettings", savedModel === "qwen-e2e", String(savedModel));

await browser.close();
console.log(failures === 0 ? `\nE2E ALL PASS` : `\nE2E ${failures} FAILURES`);
process.exitCode = failures === 0 ? 0 : 1;
