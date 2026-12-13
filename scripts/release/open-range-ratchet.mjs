/**
 * Phase 7 — no newly added direct dependency may use an open range (^/~/>/</*).
 * Existing open ranges are baselined; conversion is owned by Bundle Freshness.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scanCodeQualityDependencyRanges } from "./code-quality-repo-evidence.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BASELINE_PATH = path.join(ROOT, "scripts/release/open-dependency-range-baseline.json");

function loadPackageFiles() {
  const tracked = execFileSync("git", ["ls-files"], {
    cwd: ROOT,
    encoding: "utf8"
  })
    .trim()
    .split("\n")
    .filter(Boolean);
  const paths = tracked.filter((entry) => /(?:^|\/)package\.json$/.test(entry));
  return paths.map((rel) => ({
    path: rel,
    content: readFileSync(path.join(ROOT, rel), "utf8")
  }));
}

function rangeKey(entry) {
  return `${entry.file}::${entry.group}::${entry.name}`;
}

function main() {
  const writeBaseline = process.argv.includes("--write-baseline");
  const current = scanCodeQualityDependencyRanges(loadPackageFiles());
  const keys = current.openDirectRanges.map(rangeKey).sort();

  if (writeBaseline) {
    const artifact = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      note: "Phase 7 no-new-open-range baseline. Bundle Freshness owns conversion to exact pins.",
      openDirectRanges: current.openDirectRanges,
      keys
    };
    writeFileSync(BASELINE_PATH, `${JSON.stringify(artifact, null, 2)}\n`);
    console.log(`Wrote open-range baseline (${keys.length} entries) → ${BASELINE_PATH}`);
    return;
  }

  const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
  const baselineKeys = new Set(baseline.keys ?? []);
  const novel = keys.filter((key) => !baselineKeys.has(key));
  const countGrew = keys.length > (baseline.keys?.length ?? 0);

  if (novel.length > 0 || countGrew) {
    console.error("Open-range ratchet failed:");
    if (countGrew) {
      console.error(`  count ${keys.length} > baseline ${baseline.keys?.length ?? 0}`);
    }
    for (const key of novel) console.error(`  new open range: ${key}`);
    console.error(
      "Pin new direct deps with exact versions (npm install --save-exact). Existing conversion: Bundle Freshness tracker."
    );
    process.exit(1);
  }

  console.log(`Open-range ratchet OK (${keys.length} baselined open ranges; no new entries).`);
}

main();
