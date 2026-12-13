/**
 * Lean skill injection policy — progressive disclosure for skill packages.
 *
 * Like Claude's skill loader, only SKILL.md enters the prompt by default; the
 * rest of the package (scripts, references, templates) is listed as a compact
 * file map and read on demand with `read_skill_file`. Greedily embedding every
 * text file until the token budget ran out spent the prefix on files the task
 * never needed. This plane:
 *   - defaults inject_assets to `none` for every skill
 *   - embeds files only when frontmatter explicitly asks (`greedy` / `allowlist`)
 */

import type { SkillAsset } from "./types.js";

export type SkillInjectAssetsMode = "greedy" | "none" | "allowlist";

/** Parse `inject_assets` frontmatter (`none` | `allowlist` | `greedy` / `all`). */
export function parseInjectAssets(raw: unknown): SkillInjectAssetsMode | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === "none" || trimmed === "false" || trimmed === "0") return "none";
  if (trimmed === "allowlist" || trimmed === "whitelist") return "allowlist";
  if (trimmed === "greedy" || trimmed === "all" || trimmed === "true" || trimmed === "1") {
    return "greedy";
  }
  return undefined;
}

/** Parse `inject_allowlist` / `inject_assets_allowlist` as relative path list. */
export function parseInjectAllowlist(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => (typeof item === "string" ? item.trim().replace(/\\/g, "/") : ""))
      .filter(Boolean);
  }
  if (typeof raw === "string" && raw.trim()) {
    return [raw.trim().replace(/\\/g, "/")];
  }
  return [];
}

/**
 * Resolve effective asset embed mode. Only explicit frontmatter embeds files;
 * the default is the on-demand file map.
 */
export function resolveSkillInjectAssetsMode(skill: {
  injectAssets?: SkillInjectAssetsMode | undefined;
  injectAllowlist?: string[] | undefined;
}): SkillInjectAssetsMode {
  if (skill.injectAssets === "allowlist" && (skill.injectAllowlist?.length ?? 0) === 0) {
    return "none";
  }
  return skill.injectAssets ?? "none";
}

function normalizeRel(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "");
}

function allowlistMatches(relativePath: string, allowlist: string[]): boolean {
  const rel = normalizeRel(relativePath);
  return allowlist.some((entry) => {
    const needle = normalizeRel(entry);
    return rel === needle || rel.endsWith(`/${needle}`) || rel.startsWith(`${needle}/`);
  });
}

/**
 * Partition assets for injection under the resolved mode.
 * - greedy: all embeddable candidates (caller applies token budget)
 * - allowlist: only matching paths embed; rest path-list
 * - none: nothing embeds; compact path map instead of dumping every binary
 */
export function selectAssetsForInjection(
  assets: SkillAsset[],
  mode: SkillInjectAssetsMode,
  allowlist: string[]
): { embeddable: SkillAsset[]; pathOnly: SkillAsset[]; useCompactMap: boolean } {
  if (mode === "none") {
    return { embeddable: [], pathOnly: assets, useCompactMap: true };
  }
  if (mode === "allowlist") {
    const embeddable: SkillAsset[] = [];
    const pathOnly: SkillAsset[] = [];
    for (const asset of assets) {
      if (asset.content !== null && allowlistMatches(asset.relativePath, allowlist)) {
        embeddable.push(asset);
      } else {
        pathOnly.push(asset);
      }
    }
    return { embeddable, pathOnly, useCompactMap: false };
  }
  // greedy
  return {
    embeddable: assets.filter((a) => a.content !== null),
    pathOnly: assets.filter((a) => a.content === null),
    useCompactMap: false
  };
}

/** Compact on-demand file map — groups by top-level dir, no file bodies. */
export function buildCompactSkillFileMap(sourceDir: string, assets: SkillAsset[]): string {
  if (assets.length === 0) {
    return `### Skill package files (read on demand with \`read_skill_file\`)\nPackage root: \`${sourceDir}\``;
  }

  const byTop = new Map<string, string[]>();
  for (const asset of assets) {
    const rel = normalizeRel(asset.relativePath);
    const slash = rel.indexOf("/");
    const top = slash === -1 ? "(root)" : rel.slice(0, slash);
    const rest = slash === -1 ? rel : rel.slice(slash + 1);
    const list = byTop.get(top) ?? [];
    list.push(rest);
    byTop.set(top, list);
  }

  const PRIORITY_TOPS = [
    "reference",
    "templates",
    "scripts",
    "examples",
    "docs",
    "(root)",
    "assets"
  ];
  const tops = [
    ...PRIORITY_TOPS.filter((t) => byTop.has(t)),
    ...[...byTop.keys()].filter((t) => !PRIORITY_TOPS.includes(t)).sort()
  ];

  const lines: string[] = [
    "### Skill package files (not embedded — read on demand with `read_skill_file`)",
    `Package root: \`${sourceDir}\``,
    "Read only the files the current step needs (for a CLOSED CATALOG, only the chosen blocks); never preload every `reference/*` file."
  ];

  for (const top of tops) {
    const files = byTop.get(top)!;
    if (top === "assets") {
      lines.push(
        `- \`assets/\` — ${files.length} asset file(s) (fonts, icons, images, CSS/JS engines)`
      );
      continue;
    }
    // Cap listed files per dir to keep the map small. Root files matter now
    // that every skill defaults to the map (Claude-style `FORMS.md` next to SKILL.md).
    const sorted = [...files].sort();
    const shown = sorted.slice(0, 24);
    const more = sorted.length > shown.length ? ` (+${sorted.length - shown.length} more)` : "";
    const label = top === "(root)" ? "root" : `\`${top}/\``;
    lines.push(`- ${label} — ${shown.map((f) => `\`${f}\``).join(", ")}${more}`);
  }

  return lines.join("\n");
}
