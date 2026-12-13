import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BUNDLE_PATHS = {
  bundleLock: "scripts/bundle-package-lock.json",
  monorepoLock: "package-lock.json",
  tiers: "scripts/bundle-dep-tiers.json",
  pin: "scripts/bundle-dep-pin.json",
  auditBaseline: "scripts/bundle-audit-baseline.json",
  runtimePkg: "packages/runtime/package.json"
};

export function repoRoot(fromUrl = import.meta.url) {
  let dir = path.dirname(fileURLToPath(fromUrl));
  while (dir !== path.dirname(dir)) {
    if (
      existsSync(path.join(dir, "package.json")) &&
      existsSync(path.join(dir, "packages/runtime/package.json"))
    ) {
      return dir;
    }
    dir = path.dirname(dir);
  }
  throw new Error("Mokun repo root not found");
}

export function readJson(root, relPath) {
  const abs = path.join(root, relPath);
  return JSON.parse(readFileSync(abs, "utf8"));
}

export function readJsonIfExists(root, relPath) {
  const abs = path.join(root, relPath);
  if (!existsSync(abs)) return null;
  return JSON.parse(readFileSync(abs, "utf8"));
}

/**
 * The monorepo's root install policy: `overrides` and the `allowScripts`
 * approvals for dependency install scripts. npm honours both only at the
 * install root, and the bundle installs `@mokun/runtime` as a linked
 * dependency of its own staging root — so the staging and audit manifests
 * carry them forward (without the approvals a stricter npm silently skips
 * the native builds).
 */
export function readBundleInstallPolicy(root) {
  const pkg = readJsonIfExists(root, "package.json");
  return { overrides: pkg?.overrides ?? {}, allowScripts: pkg?.allowScripts ?? {} };
}

export function lockPackages(lock) {
  return lock?.packages ?? {};
}

export function lockEntry(packages, name) {
  return packages[`node_modules/${name}`] ?? null;
}

export function exactVersion(packages, name) {
  return lockEntry(packages, name)?.version ?? null;
}

export function integrityFromLock(packages, name) {
  return lockEntry(packages, name)?.integrity ?? null;
}

/** Direct npm packages shipped in the bundle (runtime deps + hoists, excluding workspace). */
export function listBundledDirectPackageNames(runtimePkg) {
  const names = new Set([
    ...Object.keys(runtimePkg.dependencies ?? {}),
    ...Object.keys(runtimePkg.optionalDependencies ?? {})
  ]);
  names.delete("@mokun/core");
  return [...names].sort();
}

/**
 * Staging-lock drift against the runtime manifest. `npm ci --install-links`
 * does not reject a lock whose `file:packages/runtime` entry predates a new
 * runtime dependency — it installs the stale graph and the gap only surfaces
 * after the install as "not installed in bundled node_modules".
 *
 * @returns {string[]} errors (empty when the lock covers the manifest)
 */
export function compareBundleLockManifest(runtimePkg, bundleLock) {
  const packages = lockPackages(bundleLock);
  const declared = listBundledDirectPackageNames(runtimePkg);
  /** @type {string[]} */
  const errors = [];
  for (const name of declared) {
    if (!lockEntry(packages, name)) {
      errors.push(
        `${name}: declared in ${BUNDLE_PATHS.runtimePkg} but missing from ${BUNDLE_PATHS.bundleLock}`
      );
    }
  }
  const lockedRuntime = lockEntry(packages, "@mokun/runtime");
  if (lockedRuntime) {
    const declaredSet = new Set(declared);
    const locked = [
      ...Object.keys(lockedRuntime.dependencies ?? {}),
      ...Object.keys(lockedRuntime.optionalDependencies ?? {})
    ].filter((name) => name !== "@mokun/core");
    for (const name of locked) {
      if (!declaredSet.has(name)) {
        errors.push(
          `${name}: in ${BUNDLE_PATHS.bundleLock} but no longer declared in ${BUNDLE_PATHS.runtimePkg}`
        );
      }
    }
  }
  return errors;
}

export function readTierRegistry(root) {
  const raw = readJson(root, BUNDLE_PATHS.tiers);
  /** @type {Map<string, { name: string; tier: string; notes?: string }>} */
  const byName = new Map();
  for (const entry of raw.packages ?? []) {
    byName.set(entry.name, entry);
  }
  return { raw, byName };
}

export function requireTier(byName, packageName) {
  const entry = byName.get(packageName);
  if (!entry) {
    throw new Error(
      `missing tier for ${packageName} — add an entry to scripts/bundle-dep-tiers.json`
    );
  }
  return entry;
}

export function buildVersionsMap(runtimePkg, packages, requireFromLock) {
  /** @type {Record<string, string>} */
  const dependencies = {};
  for (const name of listBundledDirectPackageNames(runtimePkg)) {
    dependencies[name] = requireFromLock(name);
  }
  return dependencies;
}

export function buildPinPackages(root, options = {}) {
  const bundleLock = readJson(root, BUNDLE_PATHS.bundleLock);
  const runtimePkg = readJson(root, BUNDLE_PATHS.runtimePkg);
  const { byName } = readTierRegistry(root);
  const packages = lockPackages(bundleLock);

  /** @type {Record<string, { version: string; integrity: string | null; tier: string }>} */
  const pinPackages = {};
  for (const name of listBundledDirectPackageNames(runtimePkg)) {
    const version = exactVersion(packages, name);
    if (!version) {
      throw new Error(`${name} missing from ${BUNDLE_PATHS.bundleLock}`);
    }
    const tier = requireTier(byName, name).tier;
    pinPackages[name] = {
      version,
      integrity: integrityFromLock(packages, name),
      tier
    };
  }

  // The shipped Node is a decision of its own (update-node-pin.mjs), never
  // whatever Node happens to run this script.
  const node = options.node ?? readJsonIfExists(root, BUNDLE_PATHS.pin)?.node;
  if (!node?.targets) {
    throw new Error(
      `${BUNDLE_PATHS.pin} pins no Node archives — run: node scripts/update-node-pin.mjs <version>`
    );
  }

  return {
    generatedAt: new Date().toISOString(),
    note: "Extend embedding-model-pin pattern. Regenerate via: npm run bundle:sync-pin",
    node,
    packages: pinPackages
  };
}

export function readStagingVersions(root) {
  const runtimePkg = readJson(root, BUNDLE_PATHS.runtimePkg);
  const bundleLock = readJson(root, BUNDLE_PATHS.bundleLock);
  const packages = lockPackages(bundleLock);
  const versions = {};
  for (const name of listBundledDirectPackageNames(runtimePkg)) {
    const version = exactVersion(packages, name);
    if (version) versions[name] = version;
  }
  return versions;
}

export function comparePinDrift(pin, stagingVersions) {
  /** @type {string[]} */
  const errors = [];
  for (const [name, spec] of Object.entries(pin.packages ?? {})) {
    const staged = stagingVersions[name];
    if (!staged) {
      errors.push(`${name}: missing from staging lock`);
      continue;
    }
    if (staged !== spec.version) {
      errors.push(`${name}: pin ${spec.version} != staging lock ${staged}`);
    }
  }
  for (const name of Object.keys(stagingVersions)) {
    if (!pin.packages?.[name]) {
      errors.push(`${name}: present in staging lock but missing from bundle-dep-pin.json`);
    }
  }
  return errors;
}

export function parseNodeMajorMinor(versionLabel) {
  const match = /^v?(\d+)\.(\d+)/.exec(versionLabel ?? "");
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]) };
}
