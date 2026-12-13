/**
 * A write root that contains the user's home (a workspace opened AT the home
 * folder) makes every dotfile and `~/Library` entry writable: the editors',
 * agents' and version managers' own configs that run code the next time they
 * start (`~/.claude/settings.json`, `~/.cursor`, `~/.vscode/extensions`,
 * `~/.nvm`, `~/Library/Application Support/Code/User`, …). A hand list of such
 * files can never be complete, so in that case the home's top level is denied
 * as a class (every dot-entry, existing or created later, and `~/Library`) and
 * only the roots the profile grants on purpose (toolchain caches, temp, a
 * skill's state dir) are allowed back.
 */

import os from "node:os";
import path from "node:path";

import { escapeRegExp } from "../../utils/literal-string.js";
import { canonicalizeSandboxPath } from "./cache-paths.js";
import { escapeSeatbeltPath } from "./network-policy.js";

/** Top-level home entries that are denied wholesale next to the dot-entries. */
export const HOME_DENIED_DIRECTORIES = ["Library"] as const;

function within(inner: string, outer: string): boolean {
  return inner === outer || inner.startsWith(outer.endsWith(path.sep) ? outer : outer + path.sep);
}

function homeSpellings(homeDir: string): string[] {
  const resolved = path.resolve(homeDir);
  const canonical = canonicalizeSandboxPath(homeDir);
  return canonical === resolved ? [canonical] : [canonical, resolved];
}

/** True when one of the write roots is the home or one of its ancestors. */
export function writeRootContainsHome(
  roots: readonly string[],
  homeDir: string = os.homedir()
): boolean {
  const homes = homeSpellings(homeDir);
  return roots
    .flatMap((root) => [path.resolve(root), canonicalizeSandboxPath(root)])
    .some((root) => homes.some((home) => within(home, root)));
}

/** A path as an ERE literal; a quote cannot be written in a `#"…"` literal, so it matches any character. */
function literalPattern(value: string): string {
  return value
    .split('"')
    .map((part) => escapeRegExp(part))
    .join(".");
}

/**
 * Seatbelt rules for {@link writeRootContainsHome}: deny writes to every
 * top-level dot-entry of the home (a regex also covers one created later) and
 * to `~/Library`, then allow back the write roots strictly inside them.
 * Returns nothing when no write root reaches the home.
 */
export function buildHomeContainmentRules(
  writable: readonly string[],
  homeDir: string = os.homedir()
): string[] {
  if (!writeRootContainsHome(writable, homeDir)) return [];
  const homes = homeSpellings(homeDir);
  const rules = homes.flatMap((home) => [
    `(deny file-write* (regex #"^${literalPattern(home)}/\\.[^/]*(/.*)?$"))`,
    ...HOME_DENIED_DIRECTORIES.map(
      (name) => `(deny file-write* (subpath ${escapeSeatbeltPath(path.join(home, name))}))`
    )
  ]);
  const denied = (target: string) =>
    homes.some(
      (home) =>
        target.startsWith(`${home}${path.sep}.`) ||
        HOME_DENIED_DIRECTORIES.some((name) => within(target, path.join(home, name)))
    );
  const reallowed = [...new Set(writable.flatMap((root) => homeSpellings(root)))].filter((root) =>
    denied(root)
  );
  return [
    ...rules,
    ...reallowed.map((root) => `(allow file-write* (subpath ${escapeSeatbeltPath(root)}))`)
  ];
}

/**
 * The directories of the home that {@link buildHomeContainmentRules} denies
 * and that exist now, for adapters without path patterns (bubblewrap binds
 * each one read-only). `exists` lists the home's top-level entry names.
 */
export function homeContainmentTargets(
  writable: readonly string[],
  entries: readonly string[],
  homeDir: string = os.homedir()
): string[] {
  if (!writeRootContainsHome(writable, homeDir)) return [];
  const home = canonicalizeSandboxPath(homeDir);
  return entries
    .filter(
      (name) =>
        name.startsWith(".") || (HOME_DENIED_DIRECTORIES as readonly string[]).includes(name)
    )
    .map((name) => path.join(home, name));
}
