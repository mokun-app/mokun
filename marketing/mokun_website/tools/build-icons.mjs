// Bundles the Phosphor SVGs the pages use into one sprite: assets/img/icons.svg.
//   node marketing/mokun_website/tools/build-icons.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const NAMES = [
  "arrow-right",
  "download-simple",
  "chat-circle",
  "code",
  "palette",
  "lightning",
  "apple-logo",
  "linux-logo",
  "device-mobile",
  "browser",
  // From the Phosphor font by phosphor-from-font.mjs.
  "folders",
  "brain",
  "tree-structure",
  "plug",
  "puzzle-piece",
  "file-text",
  "microphone",
  "shield-check",
  "seal-check",
  "clock-counter-clockwise",
  "hard-drives",
  "gauge",
  "globe",
  "check-circle",
  "google-chrome-logo",
  "app-store-logo"
];
const symbols = NAMES.map((name) => {
  const svg = readFileSync(join(root, "assets/icons", `${name}.svg`), "utf8");
  const viewBox = svg.match(/viewBox="([^"]+)"/)[1];
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  return `<symbol id="i-${name}" viewBox="${viewBox}" fill="currentColor">${inner}</symbol>`;
});
writeFileSync(
  join(root, "assets/img/icons.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg">${symbols.join("")}</svg>\n`
);
console.log(`icons.svg: ${NAMES.length} symbols`);
