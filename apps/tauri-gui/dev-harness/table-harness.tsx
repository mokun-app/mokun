/**
 * Dev-only page for looking at a wide Markdown table: vite dev serves
 * `/dev-harness/table.html`. Query: `theme=light|dark`. Invented data.
 */

import { createRoot } from "react-dom/client";
import { MarkdownRenderer } from "../src/features/chat/MarkdownRenderer.js";
import { paletteFor, type ThemeMode } from "../src/ui/theme/tokens.js";
import "../src/ui/theme/globals.css";
import "../src/ui/theme/light.css";
import "../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
document.documentElement.dataset.theme = mode;
document.body.style.cssText = `margin:0;background:${paletteFor(mode).windowBackground};font-family:system-ui,sans-serif`;

const header = [
  "Model",
  "Display",
  "Battery life",
  "Weight",
  "Storage options",
  "Ports",
  "Price from",
  "Availability"
];
const rows = ["Alpha", "Borealis", "Cinder", "Dune", "Ember"].map((name, i) => [
  `Lumen ${name}`,
  `${13 + i}-inch panel, 120 Hz`,
  `${10 + i * 2} hours of mixed use`,
  `${(1.1 + i * 0.1).toFixed(1)} kg`,
  "256 GB, 512 GB or 1 TB",
  `${2 + i} USB-C, headphone jack`,
  `${899 + i * 150} EUR`,
  i % 2 ? "In stock" : "Ships in two weeks"
]);
const table = [header, header.map(() => "---"), ...rows]
  .map((r) => `| ${r.join(" | ")} |`)
  .join("\n");

createRoot(document.getElementById("root") as HTMLElement).render(
  <div style={{ width: 640, padding: 16, margin: "0 auto" }}>
    <MarkdownRenderer mode={mode} text={`Here is the comparison:\n\n${table}\n\nDone.`} />
  </div>
);
