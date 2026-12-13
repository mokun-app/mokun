import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Rewrite the manifest of an unzipped backup as a version 1 one (no checksums)
 * and put it back into `zip`: the shape of a backup made before checksums, or
 * of an archive a test extends by hand.
 */
export function rewriteAsVersion1(extractDir: string, zip: string): void {
  const file = path.join(extractDir, "mokun-backup.json");
  const manifest = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  delete manifest.files;
  delete manifest.redaction;
  delete manifest.projects;
  writeFileSync(file, JSON.stringify({ ...manifest, schemaVersion: 1 }));
  execFileSync("zip", ["-q", zip, "mokun-backup.json"], { cwd: extractDir });
}
