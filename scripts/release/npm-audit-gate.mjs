/**
 * `npm audit --omit=dev` for one workspace (arguments pass through), failing
 * on high / critical advisories that scripts/bundle-audit-baseline.json does
 * not accept. The baseline's own honesty (no fix released, advisory still
 * live) is checked by check-bundle-freshness.mjs.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { unacceptedAdvisories } from "./advisory-freshness.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const baseline = JSON.parse(
  readFileSync(path.join(root, "scripts/bundle-audit-baseline.json"), "utf8")
);

function audit(args) {
  try {
    return execFileSync("npm", ["audit", "--omit=dev", "--json", ...args], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024
    });
  } catch (error) {
    const stdout = error && typeof error === "object" ? error.stdout : undefined;
    if (typeof stdout === "string" && stdout.trim()) return stdout;
    throw error;
  }
}

const report = JSON.parse(audit(process.argv.slice(2)));
const accepted = baseline.packages ?? {};
for (const [name, note] of Object.entries(accepted)) {
  if (report.vulnerabilities?.[name]) console.warn(`warn: accepted advisory: ${name} — ${note}`);
}
const blocking = unacceptedAdvisories(report, accepted);
if (blocking.length > 0) {
  console.error("npm audit gate failed:");
  for (const line of blocking) console.error(`- ${line}`);
  process.exit(1);
}
console.log("npm audit gate passed.");
