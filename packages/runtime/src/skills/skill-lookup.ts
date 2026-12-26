/**
 * Skill lookup — one resolver for "which skill does this key name?".
 *
 * Shared by `load_skill` (via SkillProjectView.findMeta) and typed slash commands,
 * so an id, a legacy id from persisted settings, a plugin skill's bare name,
 * and a separator-loose spelling resolve the same way everywhere.
 */

import { pluginBareSkillName } from "../utils/skill-identity.js";

export interface SkillLookupEntry {
  id: string;
  name: string;
  slashCommand?: string | undefined;
  legacyIds?: string[] | undefined;
}

export interface SkillLookupOptions<T = SkillLookupEntry> {
  /** Also match the display name (tool args carry it; typed commands cannot). */
  matchName?: boolean;
  /** Separator/casing-insensitive fallback (`last-30-days` → `last30days`). */
  loose?: boolean;
  /**
   * Narrows an ambiguous tier to the entries the caller can actually use (e.g.
   * what the model's catalog offers), so an unusable twin never blocks the
   * usable one. One preferred hit matches; several stay ambiguous among them.
   */
  prefer?: (entry: T) => boolean;
}

/** Collapse separators/casing so `last-30-days` and `last30days` compare equal. */
export function normalizeSkillKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** Slash spelling without the leading `/`, lowercased. */
export function skillSlashName(entry: SkillLookupEntry): string {
  return (entry.slashCommand ?? `/${entry.id}`).trim().replace(/^\//, "").toLowerCase();
}

export interface SkillKeyResolution<T> {
  /** The one skill the key names, when it names exactly one. */
  match: T | undefined;
  /** Every skill an ambiguous key names (empty when matched or not found). */
  candidates: T[];
}

function resolved<T>(hits: readonly T[]): SkillKeyResolution<T> {
  return hits.length === 1
    ? { match: hits[0], candidates: [] }
    : { match: undefined, candidates: [...hits] };
}

/**
 * Resolve a key to a skill in precedence tiers: exact id; then an alias (slash
 * spelling, legacy id, display name); then a plugin skill's bare name; then the
 * loose fallback. Several hits in the deciding tier are ambiguous and resolve
 * to nothing rather than to whichever was discovered first (two plugins
 * shipping `review`). An exact id wins, so a standalone skill beats a plugin's
 * bare name.
 *
 * `prefer` applies before tiers: the first tier with a preferred (usable) hit
 * decides, so a disabled or other-surface standalone `review` never shadows the
 * usable `p:review`. Only when no tier has a preferred hit does the first tier
 * with any hit decide — the caller then reports why that skill is unusable.
 */
export function resolveSkillKey<T extends SkillLookupEntry>(
  entries: readonly T[],
  key: string,
  options: SkillLookupOptions<T> = {}
): SkillKeyResolution<T> {
  const none: SkillKeyResolution<T> = { match: undefined, candidates: [] };
  const needle = key.trim().toLowerCase();
  if (!needle) return none;

  const tiers: Array<() => T[]> = [
    () => entries.filter((e) => e.id.toLowerCase() === needle),
    () =>
      entries.filter(
        (e) =>
          skillSlashName(e) === needle ||
          (e.legacyIds ?? []).includes(needle) ||
          (options.matchName === true && e.name.toLowerCase() === needle)
      ),
    () => entries.filter((e) => pluginBareSkillName(e.id.toLowerCase()) === needle)
  ];
  // Models derive the id from user prose, so "last 30 days" reaches us for a
  // skill installed as `last30days`. Same tolerance class as the
  // JSON-stringified tool args local models emit — exact matches win first.
  const loose = options.loose ? normalizeSkillKey(needle) : "";
  if (loose) {
    tiers.push(() =>
      entries.filter(
        (e) =>
          normalizeSkillKey(e.id) === loose ||
          normalizeSkillKey(skillSlashName(e)) === loose ||
          (options.matchName === true && normalizeSkillKey(e.name) === loose) ||
          normalizeSkillKey(pluginBareSkillName(e.id) ?? "") === loose
      )
    );
  }

  const hitsByTier = tiers.map((tier) => [...new Set(tier())]);
  const prefer = options.prefer;
  if (prefer) {
    for (const hits of hitsByTier) {
      const preferred = hits.filter(prefer);
      if (preferred.length > 0) return resolved(preferred);
    }
  }
  const first = hitsByTier.find((hits) => hits.length > 0);
  return first ? resolved(first) : none;
}

/** The one skill `key` names; undefined when none does or the key is ambiguous. */
export function findSkillByKey<T extends SkillLookupEntry>(
  entries: readonly T[],
  key: string,
  options: SkillLookupOptions<T> = {}
): T | undefined {
  return resolveSkillKey(entries, key, options).match;
}

/** Tool-facing message for a key that named no skill or several. */
export function describeUnresolvedSkillKey(
  key: string,
  candidates: readonly SkillLookupEntry[],
  toolName: string
): string {
  if (candidates.length === 0) return `Skill not found: ${key}`;
  const ids = candidates
    .map((c) => c.id)
    .sort()
    .join(", ");
  return `Skill "${key}" is ambiguous — call ${toolName} again with one of these ids: ${ids}.`;
}
