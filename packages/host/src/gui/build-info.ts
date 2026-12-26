/**
 * Runtime build identity.
 *
 * The build hash lets the Swift app and the runtime detect drift at connect
 * time (a stale bundled `dist` vs. the app that launched it) instead of failing
 * later as opaque decode errors. Resolution order, most authoritative first:
 *
 *   1. `MOKUN_BUILD_HASH` env — set explicitly by tooling/tests.
 *   2. `buildHash` field of the bundle `manifest.json` — stamped by the release
 *      pipeline (`bundle-runtime.sh`).
 *   3. A dev fallback derived from the CLI package version — stable within a
 *      checkout, clearly marked `dev-` so it is never mistaken for a release.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { noteSuppressedError } from "@mokun/runtime";

/** Protocol version of the Swift↔runtime IPC contract. Bump on breaking changes.
 *  Must stay equal to `IPC_PROTOCOL_VERSION` in `@mokun/runtime` ipc-server.ts. */
export const PROTOCOL_VERSION = 1;

let cached: string | undefined;

function moduleDir(): string {
  try {
    return path.dirname(fileURLToPath(import.meta.url));
  } catch {
    return process.cwd();
  }
}

function readManifestBuildHash(): string | undefined {
  const dir = moduleDir();
  // build-info.js lives at <root>/host-dist/gui/build-info.js in a bundle; the
  // manifest sits at the bundle root. Probe a few plausible ancestors.
  const candidates = [
    path.join(dir, "..", "..", "manifest.json"),
    path.join(dir, "..", "..", "..", "manifest.json"),
    path.join(dir, "..", "manifest.json")
  ];
  for (const candidate of candidates) {
    try {
      if (!existsSync(candidate)) continue;
      const manifest = JSON.parse(readFileSync(candidate, "utf-8")) as { buildHash?: unknown };
      if (typeof manifest.buildHash === "string" && manifest.buildHash.length > 0) {
        return manifest.buildHash;
      }
    } catch (error) {
      // try the next candidate
      noteSuppressedError("build-info.readManifestBuildHash", error, "probe");
    }
  }
  return undefined;
}

function devFallback(): string {
  let version = "0.0.0";
  try {
    const pkgPath = path.join(moduleDir(), "..", "..", "package.json");
    if (existsSync(pkgPath)) {
      version =
        (JSON.parse(readFileSync(pkgPath, "utf-8")) as { version?: string }).version ?? version;
    }
  } catch (error) {
    noteSuppressedError("build-info.devFallback", error, "probe");
  }
  return `dev-${createHash("sha256").update(version).digest("hex").slice(0, 12)}`;
}

/** The build hash for this runtime process (memoized). */
export function getBuildHash(): string {
  if (cached) return cached;
  cached =
    (process.env.MOKUN_BUILD_HASH && process.env.MOKUN_BUILD_HASH.trim()) ||
    readManifestBuildHash() ||
    devFallback();
  return cached;
}
