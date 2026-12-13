// Builds the extension and zips dist/ for the Chrome Web Store. The store assigns the extension id
// at the first upload, so the zip carries a manifest without the development `key`.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

execFileSync(process.execPath, [path.join(root, "scripts/build.mjs")], { stdio: "inherit" });

const manifest = JSON.parse(readFileSync(path.join(dist, "manifest.json"), "utf8"));
delete manifest.key;

const releaseDir = path.join(root, "release");
const zipPath = path.join(releaseDir, `mokun-browser-extension-${manifest.version}.zip`);
mkdirSync(releaseDir, { recursive: true });
rmSync(zipPath, { force: true });

const stage = mkdtempSync(path.join(tmpdir(), "mokun-extension-"));
try {
  cpSync(dist, stage, { recursive: true });
  writeFileSync(path.join(stage, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  execFileSync("zip", ["-q", "-r", "-X", zipPath, ".", "-x", "*.DS_Store"], { cwd: stage });
} finally {
  rmSync(stage, { recursive: true, force: true });
}
console.log(zipPath);
