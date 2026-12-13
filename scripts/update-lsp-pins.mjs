/**
 * Rewrite `packages/runtime/src/lsp/lsp-pin.json`: the newest registry version
 * (under the pin file's `belowMajor` ceiling, where one is set) of every npm package the language-server installer offers (the packages named
 * in `packages/runtime/src/lsp/defaults.json`). The pin file lives beside the
 * catalog because the runtime reads it at install time — `scripts/` is not part
 * of the shipped backend bundle.
 *
 * CLI: node scripts/update-lsp-pins.mjs
 */

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lspDir = path.join(root, "packages", "runtime", "src", "lsp");

/** Every npm package the catalog installs, sorted and de-duplicated. */
export function npmPackagesOf(defaults) {
  const names = new Set();
  for (const config of Object.values(defaults)) {
    if (config?.install?.method === "npm")
      for (const name of config.install.packages ?? []) names.add(name);
  }
  return [...names].sort();
}

async function registryJson(name, suffix) {
  const response = await fetch(`https://registry.npmjs.org/${name.replace("/", "%2F")}${suffix}`);
  if (!response.ok) throw new Error(`npm registry ${name}: HTTP ${response.status}`);
  return response.json();
}

async function latestFromRegistry(name) {
  const { version } = await registryJson(name, "/latest");
  if (typeof version !== "string") throw new Error(`npm registry ${name}: no version`);
  return version;
}

async function versionsFromRegistry(name) {
  const { versions } = await registryJson(name, "");
  return Object.keys(versions ?? {});
}

/** Newest stable `x.y.z` of `versions` whose major is below `major`, or null. */
export function newestBelowMajor(versions, major) {
  let best = null;
  for (const version of versions) {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
    if (!match) continue;
    const parts = match.slice(1).map(Number);
    if (parts[0] >= major) continue;
    const lead = best ? parts.findIndex((part, i) => part !== best[i]) : 0;
    if (!best || (lead >= 0 && parts[lead] > best[lead])) best = parts;
  }
  return best ? best.join(".") : null;
}

/**
 * `{ package: exact version }` for `names`: the registry's `latest`, or for a
 * package listed in `belowMajor` the newest stable release under that major.
 */
export async function resolvePins(
  names,
  latest = latestFromRegistry,
  belowMajor = {},
  versionsOf = versionsFromRegistry
) {
  const pins = {};
  for (const name of names) {
    const ceiling = belowMajor[name];
    if (ceiling === undefined) {
      pins[name] = await latest(name);
      continue;
    }
    const version = newestBelowMajor(await versionsOf(name), ceiling);
    if (!version) throw new Error(`npm registry ${name}: no stable release below ${ceiling}`);
    pins[name] = version;
  }
  return pins;
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (entry === fileURLToPath(import.meta.url)) {
  const defaults = JSON.parse(readFileSync(path.join(lspDir, "defaults.json"), "utf8"));
  const pinPath = path.join(lspDir, "lsp-pin.json");
  const pin = JSON.parse(readFileSync(pinPath, "utf8"));
  pin.npm = await resolvePins(npmPackagesOf(defaults), latestFromRegistry, pin.belowMajor ?? {});
  writeFileSync(pinPath, `${JSON.stringify(pin, null, 2)}\n`);
  console.log(
    `lsp-pin.json: ${Object.entries(pin.npm)
      .map(([n, v]) => `${n}@${v}`)
      .join(", ")}`
  );
}
