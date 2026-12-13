/**
 * Dev-only page for looking at the Sources chip row: vite dev serves
 * `/dev-harness/citations.html`; the production build only takes `index.html`.
 * Query: `theme=light|dark`. Invented data.
 */

import { createRoot } from "react-dom/client";
import { Citations } from "../src/features/chat/Citations.js";
import { paletteFor, type ThemeMode } from "../src/ui/theme/tokens.js";
import "../src/ui/theme/globals.css";
import "../src/ui/theme/light.css";
import "../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
document.documentElement.dataset.theme = mode;
document.body.style.cssText = `margin:0;background:${paletteFor(mode).windowBackground};font-family:system-ui,sans-serif`;

const hosts = [
  "example-music.org",
  "sample-wiki.net",
  "demo-news.com",
  "invented-journal.io",
  "test-archive.org",
  "fake-encyclopedia.com",
  "mock-blog.dev",
  "placeholder-press.net",
  "example-reviews.org",
  "sample-docs.io"
];
const citations = hosts.map((host, index) => ({
  url: `https://${host}/page${index}`,
  title: `Invented title ${index + 1}`,
  snippet: `Invented snippet text for source ${index + 1}, long enough to wrap onto a second line in the hover card.`
}));

createRoot(document.getElementById("root") as HTMLElement).render(
  <div style={{ width: 700, padding: 16, margin: "0 auto" }}>
    <Citations mode={mode} citations={citations} />
  </div>
);
