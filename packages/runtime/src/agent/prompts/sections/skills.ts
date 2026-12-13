/**
 * Skills section — a compact, plain-markdown listing plus a short selection
 * rule. Deliberately NOT an XML protocol: small local models handle a positive
 * markdown instruction far more reliably than a multi-step meta-cognitive gate,
 * and they leak stray XML control tags (e.g. verification flags) into visible
 * output. Keep the format consistent with the rest of the prompt (markdown,
 * not XML) so the model has one unambiguous output mode.
 */

import { normalizeSkillKey } from "../../../skills/skill-lookup.js";
import { pluginBareSkillName } from "../../../skills/skill-identity.js";
import { truncate } from "../../../utils/text-utils.js";

export interface SkillInfo {
  /**
   * The key `load_skill` takes (`plugin:skill` for plugin skills). Optional only
   * so a Context Epoch baseline persisted before ids were listed still renders.
   */
  id?: string;
  name: string;
  description: string;
  path?: string;
}

// The catalog is the model's only way to discover a skill (there is no lexical
// auto-activation), so every skill is listed by name — none may fall off the
// end. Descriptions share one budget: short ones keep their full text and the
// rest split what is left evenly, so "Use when …" trigger clauses survive
// instead of an alphabetical cut. ~12k chars ≈ 3k tokens, written ONCE into
// history as the Context Epoch baseline (`mokun/skill-catalog`), not re-served
// per turn — ~5% of the 64k default window for a trigger-complete catalog.
// Deterministic for the same input so the Epoch baseline stays byte-stable.
const SKILL_CATALOG_DESCRIPTION_CHAR_BUDGET = 12_000;
/** Generous enough for the first sentence plus its "Use when …" clause. */
const MAX_SKILL_DESCRIPTION_CHARS = 400; // @provenance design
/** Very large installs still get the leading clause of every description. */
const MIN_SKILL_DESCRIPTION_CHARS = 80; // @provenance design

/**
 * Largest per-entry cap `c` with Σ min(len, c) ≤ budget (water-filling), clamped
 * to [MIN, MAX]. Entries shorter than their fair share donate the remainder.
 */
export function resolveSkillDescriptionCap(lengths: readonly number[]): number {
  const sorted = [...lengths].sort((a, b) => a - b);
  let remaining = SKILL_CATALOG_DESCRIPTION_CHAR_BUDGET;
  let cap = MAX_SKILL_DESCRIPTION_CHARS;
  for (let i = 0; i < sorted.length; i++) {
    const share = Math.floor(remaining / (sorted.length - i));
    if (sorted[i]! > share) {
      cap = share;
      break;
    }
    remaining -= sorted[i]!;
  }
  return Math.max(MIN_SKILL_DESCRIPTION_CHARS, Math.min(MAX_SKILL_DESCRIPTION_CHARS, cap));
}

function clampDescription(description: string, cap: number): string {
  if (description.length <= cap) return description;
  const cut = truncate(description, cap - 1, "");
  const wordEnd = cut.lastIndexOf(" ");
  return `${(wordEnd > cap * 0.6 ? cut.slice(0, wordEnd) : cut).trimEnd()}…`;
}

/**
 * Catalog key plus the display name when it says more than the id. Plugin skills
 * compare against their bare name, so `alpha:review` named "review" stays terse.
 */
function catalogLabel(skill: SkillInfo): string {
  const key = skill.id ?? skill.name;
  const bare = pluginBareSkillName(key) ?? key;
  const showName =
    skill.id !== undefined && normalizeSkillKey(skill.name) !== normalizeSkillKey(bare);
  return `\`${key}\`${showName ? ` (${skill.name})` : ""}`;
}

/**
 * Build the AVAILABLE SKILLS section from the mode-filtered skill list. Each
 * entry leads with the unambiguous id `load_skill` takes.
 */
export function buildSkillsSection(skills: SkillInfo[]): string {
  if (skills.length === 0) {
    return "";
  }

  // Multi-line YAML descriptions would otherwise break the list markup.
  const descriptions = skills.map((skill) => skill.description.replace(/\s+/g, " ").trim());
  const cap = resolveSkillDescriptionCap(descriptions.map((d) => d.length));
  const list = skills
    .map((skill, i) => {
      const location = skill.path ? ` (${skill.path})` : "";
      const description = clampDescription(descriptions[i]!, cap);
      return `- ${catalogLabel(skill)}${location}${description ? ` — ${description}` : ""}`;
    })
    .join("\n");

  return `====

AVAILABLE SKILLS

${list}

When a request clearly matches one or more of these skills, load them with \`load_skill\` (pass the id in backticks) before you act, then follow their instructions (reconciled against the user's request, which wins on conflicts). Pick the smallest set of skills that fully covers the request — prefer one when it suffices, and state the order when several are needed. Do not load a skill that is already present in this conversation, and do not preload skills you don't need. If nothing matches, just answer normally.

Skill-linked files (e.g. \`references/qa.md\`) are relative to the skill package root, not the workspace, and are not auto-loaded — read the minimum you need with \`read_skill_file\` before relying on their contents.`;
}
