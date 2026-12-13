#!/usr/bin/env node
/**
 * Regenerate scripts/bundle-dep-pin.json from bundle-package-lock.json + tiers.
 * Integrity comes from the committed staging lock (offline-safe at bundle time).
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { buildPinPackages, repoRoot, BUNDLE_PATHS } from "./lib/bundle-dep-registry.mjs";

const root = repoRoot(import.meta.url);
const outPath = path.join(root, BUNDLE_PATHS.pin);
const pin = buildPinPackages(root);
writeFileSync(outPath, `${JSON.stringify(pin, null, 2)}\n`, "utf8");
console.log(`Wrote ${BUNDLE_PATHS.pin} (${Object.keys(pin.packages).length} packages)`);
