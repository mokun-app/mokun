import { createRequire } from "node:module";
import type * as Semver from "semver";

import { loadOnce } from "./load-once.js";

const requireOwn = createRequire(import.meta.url);
const semver = loadOnce(() => requireOwn("semver") as typeof Semver);

/**
 * npm-style range check for `engines` fields. Prerelease tags and build
 * metadata on the version are dropped — an engines check compares release
 * lines, not release candidates.
 *
 * `null` when either side is not a semver expression (dist tags, `lts/*`, a
 * bare `20`): `semver.satisfies` answers false there, which a caller would
 * report as a mismatch; here it can stay silent instead of guessing.
 */
export function satisfiesSemverRange(version: string, range: string): boolean | null {
  const parsed = semver().parse(version.trim());
  if (!parsed || semver().validRange(range) === null) return null;
  return semver().satisfies(`${parsed.major}.${parsed.minor}.${parsed.patch}`, range);
}
