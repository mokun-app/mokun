#!/usr/bin/env node
/**
 * Write dependency-digests.json and verify installed versions against bundle-dep-pin.json.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const nodeModulesDir = process.argv[2];
const pinPath = process.argv[3];
const outPath = process.argv[4];

if (!nodeModulesDir || !outPath) {
  console.error("usage: write-dependency-digests.mjs <nodeModulesDir> [pinPath] <outPath>");
  process.exit(1);
}

/** @type {Record<string, { version: string; integrity?: string; tier?: string }> | null} */
let pin = null;
if (pinPath && existsSync(pinPath)) {
  pin = JSON.parse(readFileSync(pinPath, "utf8")).packages ?? {};
}

/** @type {Record<string, { version: string; integrity?: string; tier?: string }>} */
const packages = {};
/** @type {string[]} */
const errors = [];
/** @type {string[]} */
const warnings = [];

const names = pin ? Object.keys(pin).sort() : [];

if (names.length === 0) {
  console.error("  ⚠ bundle-dep-pin.json missing or empty — dependency digests are version-only");
}

for (const name of names) {
  const pkgJsonPath = path.join(nodeModulesDir, name, "package.json");
  if (!existsSync(pkgJsonPath)) {
    errors.push(`${name}: not installed in bundled node_modules`);
    continue;
  }
  const installed = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
  const expected = pin[name];
  if (installed.version !== expected.version) {
    errors.push(
      `${name}: installed ${installed.version} != pinned ${expected.version} (bundle-dep-pin.json)`
    );
  }
  const entry = { version: installed.version, tier: expected.tier };
  if (expected.integrity) {
    entry.integrity = expected.integrity;
  } else {
    warnings.push(`${name}: no integrity in pin — record only`);
  }
  packages[name] = entry;
}

if (errors.length > 0) {
  console.error("  ✗ bundled dependency pin verification failed:");
  for (const err of errors) console.error(`    - ${err}`);
  process.exit(1);
}

for (const warn of warnings) {
  console.log(`  ⚠ ${warn}`);
}

const out = {
  generatedAt: new Date().toISOString(),
  dependencyPin: "scripts/bundle-dep-pin.json",
  packages
};
writeFileSync(outPath, `${JSON.stringify(out, null, 2)}\n`, "utf8");
console.log(`  dependency digests recorded (${Object.keys(packages).length} packages)`);
