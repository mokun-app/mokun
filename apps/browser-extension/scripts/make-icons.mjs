// Regenerates public/icons/icon-{16,32,48,128}.png from the app icon with macOS `sips`.
// The 128 px icon carries 96 px of artwork inside 16 px of transparent padding (Chrome Web Store guideline).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.resolve(root, "../tauri-gui/src-tauri/icons/icon.png");
const outDir = path.join(root, "public/icons");

function sips(...args) {
  execFileSync("sips", args, { stdio: "ignore" });
}

mkdirSync(outDir, { recursive: true });
for (const size of [16, 32, 48]) {
  sips("-z", String(size), String(size), source, "--out", path.join(outDir, `icon-${size}.png`));
}
const work = mkdtempSync(path.join(tmpdir(), "mokun-icons-"));
try {
  const artwork = path.join(work, "artwork.png");
  sips("-z", "96", "96", source, "--out", artwork);
  sips("--padToHeightWidth", "128", "128", artwork, "--out", path.join(outDir, "icon-128.png"));
} finally {
  rmSync(work, { recursive: true, force: true });
}
