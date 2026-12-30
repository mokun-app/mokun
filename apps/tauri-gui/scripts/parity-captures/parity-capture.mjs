#!/usr/bin/env node
/**
 * Parity capture v2 — walks every reachable surface of the running SPA
 * (dev server with `?parity=1`) and screenshots each at the Swift baseline
 * window size (1920×1003). Output: scripts/parity-captures/tauri/<screen>.png
 * plus capture-log.json. Compare with scripts/parity-captures/diff-pixels.mjs.
 *
 * Usage: npm run dev (one shell) → node scripts/parity-captures/parity-capture.mjs
 */

import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(SCRIPT_DIR, "tauri");
const BASE_URL = process.env.MOKUN_PARITY_URL || "http://localhost:1420";

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1920, height: 1003 },
  // The Swift references were captured on the maintainer's en-language /
  // de-region macOS profile — pin the same deterministic locale for dates.
  locale: "de-DE"
});
const results = [];
mkdirSync(OUT_DIR, { recursive: true });

const wait = (ms) => page.waitForTimeout(ms);

// Theme and surface persist in localStorage between boots, and the Swift
// reference profile used chat font size 18 — pin all three explicitly so one
// state never leaks into the next capture.
const BOOT_DEFAULTS = { theme: "light", surface: "code", fontSize: "18" };
const CHAT_WORKSPACE = "/Users/dev/Library/Application Support/mokun/Chat Workspace";

async function boot(params = {}) {
  const url = new URL(BASE_URL);
  url.searchParams.set("parity", "1");
  for (const [key, value] of Object.entries({ ...BOOT_DEFAULTS, ...params })) {
    url.searchParams.set(key, value);
  }
  await page.goto(url.href, { waitUntil: "networkidle" });
  await wait(300);
}

async function shot(name) {
  const file = path.join(OUT_DIR, `${name}.png`);
  await page.screenshot({ path: file });
  results.push(name);
  console.log(`[parity] ${name}`);
}

async function clickTab(name) {
  await page
    .getByRole("tab", { name })
    .click()
    .catch(() => {});
  await wait(250);
}

/** Utility views open from the sidebar footer's Customize menu (Settings: gear). */
async function openUtility(label) {
  if (label === "Settings") {
    await page.getByRole("button", { name: "Open settings", exact: true }).first().click();
    return;
  }
  await page
    .getByRole("button", { name: /^Customize/ })
    .first()
    .click();
  await page.getByRole("menuitem", { name: label, exact: true }).click();
}

async function scrollTranscriptToBottom() {
  await page.evaluate(() => {
    const el = document.querySelector('[aria-label="Transcript"]');
    if (el) el.scrollTop = el.scrollHeight;
  });
  await wait(300);
}

// ── Welcome (no workspace) ────────────────────────────────────────────────────
await boot({ welcome: "1" });
await shot("welcome");

// ── Workspace surfaces (light) — one boot; shelf items are in-window views ──
await boot();
await shot("chat-populated");

// Empty and populated states boot independently so one never inherits the
// other's transcript or active-session timing.
await boot({ state: "empty" });
await shot("chat-empty");

// The Swift shelf baselines (Providers through Settings) were captured with
// the Media inspector selected. Keep that state explicit so a default-tab
// change cannot silently inflate every full-frame comparison.
await page
  .getByRole("tab", { name: "Uploads" })
  .click()
  .catch(() => {});
await wait(250);

for (const [label, file] of [
  ["Providers", "providers"],
  ["MCP", "mcp"],
  ["Memory", "memory"],
  ["Skills", "skills"],
  ["DocSync", "docsync"],
  ["Settings", "settings"]
]) {
  await openUtility(label);
  await wait(700);
  await shot(file);
}

// Settings panes. Only Models (15/16) and Appearance (46, a light capture
// despite its name) are valid Swift frames; 16–30 and 44/45 are all Models
// captures, so the other panes are captured for review, not paired.
const settingsNav = page.getByRole("navigation", { name: "Settings categories" });
for (const [pane, file] of [
  ["Agent", "settings-agent"],
  ["Appearance", "settings-appearance"],
  ["Shell & Hooks", "settings-shell"],
  ["Memory", "settings-memory"],
  ["Language Servers", "settings-lsp"],
  ["Web Search", "settings-websearch"],
  ["Integrations", "settings-integrations"],
  ["Voice", "settings-voice"],
  ["Backup", "settings-backup"],
  ["Companion app", "settings-companion"],
  ["Privacy", "settings-privacy"],
  ["Keyboard", "settings-keyboard"],
  ["Advanced", "settings-advanced"]
]) {
  await settingsNav.getByRole("button", { name: pane, exact: true }).click();
  await wait(400);
  await shot(file);
}

// Inspector captures start from a fresh code-chat boot. Shelf views do not
// promise that creating a session also navigates back to the chat surface.
// `recents=1` seeds the native recent-space fixture for the switcher popover.
await boot({ state: "empty", recents: "1" });
// Files is the Explorer (Swift 04); git review starts in the Uncommitted files slot,
// which only appears for git workspaces (captured below with `git=1`).
await clickTab("Files");
await shot("inspector-files");
await page
  .getByRole("tab", { name: "Run log" })
  .click()
  .catch(() => {});
await wait(250);
await shot("inspector-runlog");
// The former inspector Overview is the composer's Session popover.
await page
  .locator('button[aria-label^="Session"]')
  .first()
  .click()
  .catch(() => {});
await wait(250);
await shot("inspector-overview");
await page.keyboard.press("Escape").catch(() => {});
await page
  .getByRole("tab", { name: "Uploads" })
  .click()
  .catch(() => {});
await wait(250);
await shot("inspector-media-code");

// Swift 09 reference: the code-surface workspace switcher popover is open
// over the empty code surface with the Media inspector selected.
await page
  .getByRole("button", { name: "Open workspace folder" })
  .click()
  .catch(() => {});
await wait(300);
await shot("switcher-popover");
await page.keyboard.press("Escape").catch(() => {});
await page.locator("body").click({ position: { x: 900, y: 500 } });
await wait(200);

await page.getByRole("button", { name: "Show terminal" }).click();
await wait(250);
await shot("bottom-terminal-open");
await page.getByRole("button", { name: "Hide terminal" }).click();

// Swift 02: inspector collapsed through the titlebar toggle.
await boot({ state: "empty", recents: "1", inspector: "hidden" });
await page.mouse.move(900, 500);
await wait(200);
await shot("code-no-inspector");

// Git workspace: an uncommitted file opened from the inspector list in the changes column.
await boot({ state: "empty", git: "1" });
await clickTab("Uncommitted files");
await page
  .getByRole("button", { name: "Show changes in src/renderer.swift" })
  .click()
  .catch(() => {});
await wait(250);
await shot("inspector-changes");

// Session context menu + delete confirmation (Swift 41 cannot capture menus).
await boot();
await page
  .getByRole("button", { name: /^baue eine raytracing/ })
  .first()
  .click({ button: "right" })
  .catch(() => {});
await wait(250);
await shot("session-context-menu");
await page
  .getByRole("menuitem", { name: "Delete" })
  .click()
  .catch(() => {});
await wait(250);
await shot("session-delete-alert");

// ── Chat surface (mode switch) ───────────────────────────────────────────────
const chatPill = page.getByRole("radio", { name: "Chat" }).first();
await chatPill.click().catch(() => {});
await wait(300);
await shot("chat-surface-main");

// Chat projects — same catalog/detail/upload fixture as the Swift 34/35
// references (finance session list + one uploaded CSV in the Media inspector).
await boot({ surface: "chat", workspace: CHAT_WORKSPACE, fixture: "projects" });
await openUtility("Projects");
await clickTab("Uploads");
await wait(250);
await shot("projects");
await page
  .getByRole("button", { name: /^Mokun Chat A general chat space/ })
  .first()
  .click()
  .catch(() => {});
await wait(300);
await shot("projects-detail");

// Chat surface → Media/Artifacts inspector tabs
await page
  .getByRole("tab", { name: "Uploads" })
  .click()
  .catch(() => {});
await wait(250);
await shot("inspector-media-chat");

// ── Chat transcript (Swift 33) ───────────────────────────────────────────────
await boot({ surface: "chat", workspace: CHAT_WORKSPACE, fixture: "chat-transcript" });
await clickTab("Uploads");
await scrollTranscriptToBottom();
await shot("chat-transcript");

// Swift 40 opens find-in-thread over an empty Chat-mode session.
await boot({ state: "empty", surface: "chat" });
await clickTab("Uploads");
await page.keyboard.press("Control+f");
await wait(300);
await shot("find-in-thread");

// ── Composer popovers (Swift 36–39) ──────────────────────────────────────────
// Skills / MCP open from the composer "+" menu; chat tools are always on.
for (const [item, file] of [
  [/^Skills/, "skills-popover"],
  [/^MCP servers/, "mcp-popover"]
]) {
  await boot({ state: "empty", surface: "chat" });
  await page.locator('button[aria-label="Add"]').first().click();
  await page.getByRole("menuitem", { name: item }).click();
  await wait(300);
  await shot(file);
}
await boot({ state: "empty", surface: "chat" });
await clickTab("Uploads");
await page.locator('[aria-label="Message"]').click();
await page.keyboard.type("/");
await wait(300);
await shot("slash-menu");

// ── Linux / Windows chrome (no Swift frame; reviewed visually) ──────────────
await boot({ state: "empty", platform: "windows" });
await page
  .getByRole("menuitem", { name: "File" })
  .first()
  .click()
  .catch(() => {});
await wait(250);
await shot("platform-windows-menu");
await boot({ state: "empty", platform: "linux" });
await page
  .getByRole("button", { name: "Application menu" })
  .click()
  .catch(() => {});
await wait(250);
await shot("platform-linux-menu");
await boot({ welcome: "1", platform: "windows" });
await shot("welcome-windows");

// ── Dark variants ────────────────────────────────────────────────────────────
// Match the available Swift dark baseline exactly: empty Chat mode with the
// Media inspector selected. A populated session is a different visual state.
await boot({ theme: "dark", state: "empty" });
await page
  .getByRole("radio", { name: "Chat" })
  .first()
  .click()
  .catch(() => {});
await page
  .getByRole("tab", { name: "Uploads" })
  .click()
  .catch(() => {});
await wait(300);
await shot("dark-chat");
await openUtility("Providers");
await wait(250);
await shot("dark-providers");
await openUtility("Settings");
await wait(400);
await shot("dark-settings");

await boot({
  theme: "dark",
  surface: "chat",
  workspace: CHAT_WORKSPACE,
  fixture: "chat-transcript"
});
await clickTab("Uploads");
await scrollTranscriptToBottom();
await shot("dark-chat-transcript");

await browser.close();
writeFileSync(path.join(OUT_DIR, "capture-log.json"), JSON.stringify(results, null, 2));
console.log(`[parity] captured ${results.length} screens → scripts/parity-captures/tauri/`);
