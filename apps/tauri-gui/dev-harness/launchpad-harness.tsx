/**
 * Dev-only page for looking at the browser pane's start page and tab strip
 * without a runtime: vite dev serves `/dev-harness/launchpad.html`; the
 * production build only takes `index.html`, so this never ships. Query:
 * `theme=light|dark`, `data=full|hero` (hero = nothing to offer),
 * `h=` pane height in px (default 900), `lang=de|es|fr|ja|zh-Hans` draws the UI in that language. Invented data;
 * the icons are 16 px dots.
 */

import { createRoot } from "react-dom/client";
import type { BrowserLaunchpadView } from "../src/domain/browser-launchpad.js";
import type { BrowserPaneTabView } from "../src/domain/browser-pane.js";
import { BrowserLaunchpad } from "../src/features/browser/BrowserLaunchpad.js";
import { BrowserTabStrip } from "../src/features/browser/BrowserTabStrip.js";
import { shellCardStyle } from "../src/features/shell/MainShell.js";
import { paletteFor, type ThemeMode } from "../src/ui/theme/tokens.js";
import "../src/ui/theme/globals.css";
import "../src/ui/theme/light.css";
import "../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const lang = params.get("lang");
if (lang && params.get("uiLocale") !== lang) {
  // The UI language is fixed at import time (`i18n/ui-text.ts`), so a different one reloads.
  params.set("uiLocale", lang);
  window.location.replace(`${window.location.pathname}?${params.toString()}`);
}
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
document.documentElement.dataset.theme = mode;
document.body.style.cssText = `margin:0;background:${paletteFor(mode).windowBackground};font-family:system-ui,sans-serif`;

const PNG = "data:image/png;base64,";
const BLUE =
  PNG +
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAP0lEQVR4nGP4//8/AyUYq6BN3p3/2DBRBuDSjMsQkjRjM4RkzeiGkKUZ2ZBRA6hlAMXRSJWERJWkTJXMRCoGAHcLs/+lZaMoAAAAAElFTkSuQmCC";
const GREEN =
  PNG +
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAP0lEQVR4nGP4//8/AyUYq6DGgqj/2DBRBuDSjMsQkjRjM4RkzeiGkKUZ2ZBRA6hlAMXRSJWERJWkTJXMRCoGAMzXdw+IA+86AAAAAElFTkSuQmCC";
const VIOLET =
  PNG +
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAP0lEQVR4nGP4//8/AyUYq2BTwIn/2DBRBuDSjMsQkjRjM4RkzeiGkKUZ2ZBRA6hlAMXRSJWERJWkTJXMRCoGAHbywC+VaAvEAAAAAElFTkSuQmCC";

const NOW = Date.UTC(2026, 10, 17, 12, 0, 0);
const MINUTE = 60_000;

const FULL: BrowserLaunchpadView = {
  servers: [
    {
      url: "http://localhost:5173/",
      port: 5173,
      taskId: "t1",
      command: "npm run dev",
      startedAt: NOW - 2 * MINUTE,
      scriptName: "web",
      favicon: BLUE
    },
    {
      url: "http://localhost:6006/",
      port: 6006,
      taskId: "t2",
      command: "npm run storybook",
      startedAt: NOW - 47 * MINUTE,
      scriptName: "storybook"
    }
  ],
  scripts: [
    { name: "web", command: "npm run dev", script: "vite --host", port: 5173, taskId: "t1" },
    { name: "docs", command: "npm run docs", script: "astro dev", port: 4321 },
    { name: "api", command: "npm run api", script: "node server.js", port: 8080 },
    { name: "lint", command: "npm run lint", script: "eslint ." }
  ],
  recent: [
    { url: "http://localhost:5173/pricing", title: "Pricing", at: 8, favicon: BLUE },
    { url: "http://localhost:5173/login", title: "Sign in", at: 7, favicon: BLUE },
    { url: "http://localhost:6006/", title: "Storybook", at: 6 },
    {
      url: "https://docs.example.org/guide/start",
      title: "Getting started",
      at: 5,
      favicon: GREEN
    },
    { url: "https://example.net/changelog", title: "Changelog", at: 4, favicon: VIOLET },
    { url: "http://localhost:4321/", title: "Docs home", at: 3 },
    { url: "https://status.example.com/", title: "System status", at: 2 },
    { url: "https://blog.example.io/posts/launch-notes", title: "", at: 1 }
  ]
};

const TABS: BrowserPaneTabView[] = [
  {
    id: "a",
    title: "Pricing",
    url: "http://localhost:5173/pricing",
    active: true,
    crashed: false,
    favicon: BLUE
  },
  {
    id: "b",
    title: "Getting started",
    url: "https://docs.example.org/guide",
    active: false,
    crashed: false,
    favicon: GREEN
  },
  { id: "c", title: "Docs home", url: "http://localhost:4321/", active: false, crashed: false },
  { id: "d", title: "", url: "", active: false, crashed: false }
];

const view: BrowserLaunchpadView =
  params.get("data") === "hero" ? { servers: [], scripts: [], recent: [] } : FULL;

createRoot(document.getElementById("root") as HTMLElement).render(
  <div
    style={{
      width: 720,
      height: Number(params.get("h")) || 900,
      boxSizing: "border-box",
      padding: 8,
      display: "flex"
    }}
  >
    <div style={{ ...shellCardStyle(mode, "paper"), display: "flex", flexDirection: "column" }}>
      <div style={{ height: 8, flexShrink: 0 }} />
      <BrowserTabStrip
        mode={mode}
        tabs={TABS}
        agentTabId="b"
        onSelect={() => {}}
        onClose={() => {}}
        onNewTab={() => {}}
      />
      <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
        <BrowserLaunchpad
          mode={mode}
          launchpad={view}
          starting={new Set(["docs"])}
          error={null}
          platform="macos"
          now={NOW}
          onOpen={() => {}}
          onStart={() => {}}
          onFocusAddress={() => {}}
        />
      </div>
    </div>
  </div>
);
