import path from "node:path";

/**
 * The shared page scripts a template loads as `vendor/<file>` (`<script src="vendor/anime.umd.min.js">`).
 * The pack stages them outside the template folder: general ones under the skill's `references/vendor/`,
 * the clip engine at the skill root. Everything that has to find them — the copy into a design chat,
 * the catalog preview, the pack's contrast audit — reads the folders from here.
 */

/** Prefix of a template page's reference to a shared script. */
export const VENDOR_PREFIX = "vendor/";

/** The folders of a skill a `vendor/` file comes from, first match wins (`""` is the skill root). */
export const VENDOR_SOURCE_FOLDERS = ["references/vendor", ""] as const;

/** The skill-relative paths a `vendor/<rest>` file may live at. */
export const vendorSourcePaths = (rest: string): string[] =>
  VENDOR_SOURCE_FOLDERS.map((folder) => path.posix.join(folder, rest));

/** The skill folders as absolute directories, for a server that mounts `vendor/`. */
export const vendorSourceDirs = (skillDir: string): string[] =>
  VENDOR_SOURCE_FOLDERS.map((folder) => path.join(skillDir, folder));

/** A page's `src` / `href` values that name a shared page script (`vendor/…`), without query or fragment. */
export function vendorReferences(html: string): string[] {
  const refs = new Set<string>();
  for (const match of html.matchAll(/\b(?:src|href)\s*=\s*["']vendor\/([^"'?#]+)/gi)) {
    const rest = match[1]!;
    if (!rest.split("/").includes("..")) refs.add(rest);
  }
  return [...refs];
}
