/**
 * Build a locked production staging package.json for bundle-runtime.sh.
 * Resolves exact versions from the monorepo package-lock.json so staging
 * installs are reproducible (no floating ^ ranges).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readBundleInstallPolicy } from "./lib/bundle-dep-registry.mjs";

const root = process.argv[2] || process.cwd();
const stagePkgPath = process.argv[3];
const runtimePkgPath = process.argv[4];
const outLockHintPath = process.argv[5];

if (!stagePkgPath || !runtimePkgPath) {
  console.error(
    "usage: resolve-bundle-deps.mjs <repoRoot> <stagePackageJson> <runtimePackageJson> [outVersionsJson]"
  );
  process.exit(1);
}

const lock = JSON.parse(readFileSync(path.join(root, "package-lock.json"), "utf8"));
const packages = lock.packages ?? {};

function exactFromLock(name) {
  const entry = packages[`node_modules/${name}`];
  if (entry?.version) return entry.version;
  return null;
}

/** @deprecated Fallback defaults removed — monorepo lock must own every hoisted package. */
function requireFromLock(name, context) {
  const version = exactFromLock(name);
  if (!version) {
    console.error(
      `✗ ${name} not found in monorepo package-lock.json — add it to the workspace and run npm install first (${context})`
    );
    process.exit(1);
  }
  return version;
}

const runtimePkg = JSON.parse(readFileSync(runtimePkgPath, "utf8"));
const stagePkg = JSON.parse(readFileSync(stagePkgPath, "utf8"));

const hoistNames = [
  "@colbymchenry/codegraph",
  "web-tree-sitter",
  "tree-sitter-wasms",
  "@excel.js/exceljs",
  "officeparser",
  "epub2",
  "wikipedia-mcp",
  "@upstash/context7-mcp",
  "@sourcegraph/scip-typescript"
];

/** @type {Record<string, string>} */
const hoist = {};
for (const name of hoistNames) {
  hoist[name] = requireFromLock(name, "resolve-bundle-deps hoist");
}

const pinnedDeps = {};
for (const [name, version] of Object.entries(stagePkg.dependencies ?? {})) {
  if (name.startsWith("@mokun/")) continue;
  const locked = exactFromLock(name);
  if (!locked) {
    console.error(
      `✗ ${name} not found in monorepo package-lock.json — add it to packages/cli or packages/runtime and run npm install`
    );
    process.exit(1);
  }
  pinnedDeps[name] = locked;
}

stagePkg.dependencies = {
  ...pinnedDeps,
  "@mokun/core": "file:packages/core",
  "@mokun/runtime": "file:packages/runtime",
  ...hoist
};

const { overrides, allowScripts } = readBundleInstallPolicy(root);
if (Object.keys(overrides).length > 0) stagePkg.overrides = overrides;
if (Object.keys(allowScripts).length > 0) stagePkg.allowScripts = allowScripts;

delete (stagePkg.optionalDependencies ?? {})["@colbymchenry/codegraph"];
delete (stagePkg.optionalDependencies ?? {}).exceljs;
delete (stagePkg.optionalDependencies ?? {})["@excel.js/exceljs"];
delete (stagePkg.optionalDependencies ?? {}).officeparser;
delete (stagePkg.optionalDependencies ?? {}).epub2;
delete (stagePkg.optionalDependencies ?? {})["wikipedia-mcp"];
delete (stagePkg.optionalDependencies ?? {})["@upstash/context7-mcp"];
delete (stagePkg.optionalDependencies ?? {})["@sourcegraph/scip-typescript"];

writeFileSync(stagePkgPath, JSON.stringify(stagePkg, null, 2) + "\n");

const bundledDirect = new Set([
  ...Object.keys(runtimePkg.dependencies ?? {}),
  ...Object.keys(runtimePkg.optionalDependencies ?? {}),
  ...hoistNames
]);
bundledDirect.delete("@mokun/core");

const versions = {
  resolvedFrom: "package-lock.json",
  dependencies: Object.fromEntries(
    [...bundledDirect]
      .sort()
      .filter((n) => !n.startsWith("@mokun/"))
      .map((name) => [name, requireFromLock(name, "bundled direct")])
  )
};
if (outLockHintPath) {
  writeFileSync(outLockHintPath, JSON.stringify(versions, null, 2) + "\n");
}
console.log(
  `  pinned ${Object.keys(versions.dependencies).length} production deps to exact lockfile versions`
);
