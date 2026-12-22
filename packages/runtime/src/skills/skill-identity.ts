/**
 * Skill identity — one owner for how a SKILL.md gets its id, used by both
 * discovery and the installer so the two always agree.
 *
 * The Agent Skills spec makes the parent directory name the skill's name, and
 * the installer writes packages to `normalizeSkillDirName(name)`. So the id is
 * the explicit frontmatter `id` when an author set one, otherwise the directory
 * name — both through the same normalizer (`[a-z0-9-]`, no leading/trailing
 * dash, ≤ 64 chars). The frontmatter `name` stays the display name.
 *
 * Deriving the id from the display name instead produced ids with spaces
 * ("hook development") that no typed slash command, path rewrite, or installer
 * result could ever match.
 *
 * Plugin skills are namespaced `<plugin>:<skill>` the way Claude Code names
 * them, so two plugins shipping the same skill name no longer silently drop one.
 *
 * `legacyIds` carries the ids earlier derivations produced (display-name ids,
 * lowercased-only explicit ids), so settings persisted under them
 * (enabled/disabled lists) keep applying after the switch.
 */

import { createHash } from "node:crypto";
import path from "node:path";
import { trimEnds, trimTrailing } from "../utils/char-trim.js";

export interface SkillIdentity {
  id: string;
  name: string;
  /** Ids earlier Mokun versions derived for this skill — honoured for persisted settings. */
  legacyIds: string[] | undefined;
}

/** `[a-z0-9-]` slug of `raw` (≤ 64 chars, no edge dashes); "" when nothing survives. */
function asciiSkillSlug(raw: string): string {
  return trimTrailing(
    trimEnds(
      raw
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-"),
      "-"
    ).slice(0, 64),
    "-"
  );
}

/**
 * Skill directory normalizer: the `[a-z0-9-]` slug, or — when nothing of the
 * name survives (a name written in another script) — the hash-suffixed
 * segment of {@link normalizeSkillIdSegment}. Never throws.
 */
export function normalizeSkillDirName(name: string): string {
  return asciiSkillSlug(name) || normalizeSkillIdSegment(name);
}

/** Short stable fingerprint of a raw name (NFC, lowercased) — 8 hex of sha256. */
export function skillNameHash(raw: string): string {
  const canonical = raw.trim().normalize("NFC").toLowerCase();
  return createHash("sha256").update(canonical, "utf8").digest("hex").slice(0, 8);
}

const NON_ASCII_RE = /[\u0080-\u{10ffff}]/u;
const HASH_SUFFIX_LENGTH = 9; // "-" + 8 hex @provenance derived

/**
 * Normalizer for directory-derived id segments; never throws and never emits
 * `:` (only plugin namespacing adds it). Output is always `[a-z0-9-]`.
 *
 * An ASCII name keeps its historical slug (`My Skill!` → `my-skill`). A name
 * the slug cannot represent — non-ASCII characters, or nothing alphanumeric —
 * gets `-<8 hex>` of its raw spelling appended (`café` → `cafe-1a2b3c4d`,
 * `日本` → `skill-5e6f7a8b`), so distinct names never collapse onto one id or
 * one `skill-state/` directory.
 */
export function normalizeSkillIdSegment(raw: string): string {
  if (!NON_ASCII_RE.test(raw)) {
    const slug = asciiSkillSlug(raw);
    if (slug) return slug;
  }
  // Fold diacritics for a readable stem (`über` → `uber-…`); the hash keeps it unique.
  const slug = asciiSkillSlug(raw.normalize("NFKD").replace(/\p{M}+/gu, ""));
  const base = trimTrailing((slug || "skill").slice(0, 64 - HASH_SUFFIX_LENGTH), "-");
  return `${base || "skill"}-${skillNameHash(raw)}`;
}

/** The segment the pre-hash normalizer produced — kept as a legacy alias for persisted settings. */
function legacySkillIdSegment(raw: string): string {
  const slug = asciiSkillSlug(raw);
  if (slug) return slug;
  const fallback = raw.trim().toLowerCase();
  return fallback && !/^\.+$/.test(fallback) ? fallback : "skill";
}

/** Normalized explicit frontmatter `id`, or undefined when absent / nothing survives. */
function normalizeExplicitSkillId(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  // `id: ..` / `id: "!!"` → fall back to the directory name; `id: 日本` hashes.
  if (!asciiSkillSlug(raw) && !NON_ASCII_RE.test(raw)) return undefined;
  return normalizeSkillIdSegment(raw);
}

/** Legacy spelling of an explicit id before hashing: its slug when it had one. */
function legacyExplicitSkillId(raw: unknown): string | undefined {
  return typeof raw === "string" ? asciiSkillSlug(raw) || undefined : undefined;
}

export function deriveSkillIdentity(input: {
  frontmatterId: unknown;
  frontmatterName: unknown;
  skillDir: string;
  /** Claude plugin name when the skill ships inside an installed plugin. */
  pluginName?: string | undefined;
  /**
   * Marketplace of the plugin install — set only when two enabled installs share
   * a plugin name; the namespace becomes `<plugin>@<marketplace>`.
   */
  pluginMarketplace?: string | undefined;
}): SkillIdentity {
  const dirName = path.basename(input.skillDir);
  const name =
    typeof input.frontmatterName === "string" && input.frontmatterName.trim()
      ? input.frontmatterName.trim()
      : dirName;

  const explicit = normalizeExplicitSkillId(input.frontmatterId);
  const base = explicit ?? normalizeSkillIdSegment(dirName);
  const legacyBase = explicit
    ? legacyExplicitSkillId(input.frontmatterId)
    : legacySkillIdSegment(dirName);
  const plugin = input.pluginName ? normalizeSkillIdSegment(input.pluginName) : undefined;
  const namespace =
    plugin && input.pluginMarketplace
      ? `${plugin}@${normalizeSkillIdSegment(input.pluginMarketplace)}`
      : plugin;
  const id = namespace ? `${namespace}:${base}` : base;

  // Earlier derivations: the raw lowercased id / display name, the trimmed
  // lowercased explicit id (before explicit ids were normalized), the pre-hash
  // segment of a non-ASCII name, and the un-qualified plugin id.
  const legacySource =
    typeof input.frontmatterId === "string"
      ? input.frontmatterId
      : typeof input.frontmatterName === "string"
        ? input.frontmatterName
        : dirName;
  const legacyPlugin = input.pluginName ? legacySkillIdSegment(input.pluginName) : undefined;
  const legacy = new Set(
    [
      legacySource.toLowerCase(),
      legacySource.trim().toLowerCase(),
      legacyBase ? (legacyPlugin ? `${legacyPlugin}:${legacyBase}` : legacyBase) : ""
    ].filter((value) => value && value !== id)
  );
  return { id, name, legacyIds: legacy.size > 0 ? [...legacy] : undefined };
}

/** Bare skill name of a namespaced plugin id (`plugin:skill` → `skill`), else undefined. */
export function pluginBareSkillName(id: string): string | undefined {
  const sep = id.indexOf(":");
  return sep > 0 && sep < id.length - 1 ? id.slice(sep + 1) : undefined;
}
