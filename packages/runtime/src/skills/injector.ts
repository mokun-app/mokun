/**
 * Skill injector — renders skill content into one block (`SkillService.renderBody` wraps it for the conversation).
 *
 * Budget strategy (two-phase):
 *   Scaffold — gate on the SKILL.md SCAFFOLD only (header + package root + path
 *              rules + catalog card). The scaffold is what tells the model the
 *              skill is loaded and how to read the rest, so it is the only part
 *              that can veto injection. The body then gets whatever budget is
 *              left and is CLAMPED with a `read_skill_file` continuation
 *              pointer when it overshoots — never dropped. Gating on the body
 *              instead made a 222 KB router (54,935 tokens vs a 32,000 budget)
 *              vanish: excluded from AVAILABLE SKILLS for being active, absent
 *              from ACTIVE SKILLS for being skipped, so the model saw no trace
 *              of a skill the GUI still showed as enabled.
 *   Assets — per inject_assets policy:
 *              - none (default): compact path map only, read on demand
 *              - greedy (explicit opt-in): fill remaining budget alphabetically
 *              - allowlist: embed only listed relative paths
 *
 * This ensures SKILL.md is always injected when it fits the budget,
 * regardless of how large the surrounding asset directory is. The caller
 * passes the window-scaled budget (`resolveSkillInjectionTokenBudget`).
 */

import type { Skill, SkillAsset, SkillInjectionResult, SkillSettings } from "./types.js";
import type { SkillSurfaceMode } from "./skill-surface.js";
import fs from "node:fs";
import { resolveRealPathInsideSkill } from "./skill-package-links.js";
import { rewriteSkillDynamicContext } from "./skill-dynamic-context.js";
import { formatSkillForkDirective } from "./skill-execution-context.js";
import { formatSkillHooksNotice } from "./skill-hooks.js";
import { sortSkillsByPriority } from "./skill-priority.js";
import { countTokens } from "../utils/tokenizer.js";
import { skillOwnsVisualOutput } from "./skill-output-policy.js";
import { buildSkillOutputWriteHint } from "./skill-output-paths.js";
import {
  buildCompactSkillFileMap,
  resolveSkillInjectAssetsMode,
  selectAssetsForInjection
} from "./skill-inject-policy.js";
import {
  buildClampedSkillBodyPointer,
  clampSkillBodyToTokenBudget
} from "./skill-progressive-disclosure.js";
import {
  buildSkillToolVocabularyCard,
  detectSkillHostDialect,
  mergeSkillHostDialectNeeds,
  rewriteForeignMcpToolNames,
  skillNeedsHostDialectCard
} from "./skill-tool-vocabulary.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export interface SkillFormatOptions {
  /** Opened workspace — decides whether a project skill's hooks run. */
  workspaceRoot?: string | undefined;
}

interface SkillFormatContext {
  surface: SkillSurfaceMode;
  workspaceRoot: string | undefined;
}

/**
 * Render skills into a block appended to `currentSystemPrompt`.
 * Returns the combined result with injected text and budget tracking.
 */
export function injectSkills(
  skills: Skill[],
  settings: SkillSettings,
  currentSystemPrompt: string,
  surface: SkillSurfaceMode = "code",
  options: SkillFormatOptions = {}
): { systemPrompt: string; result: SkillInjectionResult } {
  const format: SkillFormatContext = { surface, workspaceRoot: options.workspaceRoot };
  if (!settings.enabled || skills.length === 0) {
    return {
      systemPrompt: currentSystemPrompt,
      result: { injected: [], promptText: "", skipped: [] }
    };
  }

  const sorted = sortSkillsByPriority(skills);
  const limited = sorted.slice(0, settings.maxSkillsPerTurn);
  const skipped = sorted.slice(settings.maxSkillsPerTurn);

  let skillTokensUsed = 0;
  const injected: Skill[] = [];
  const sections: string[] = [];

  for (const skill of limited) {
    // Scaffold: only the scaffold can veto injection (no body, no assets), so a
    // skill is never skipped for having a large SKILL.md or asset directory.
    const scaffoldTokens = countTokens(formatSkillCore({ ...skill, content: "" }, format));
    if (skillTokensUsed + scaffoldTokens > settings.tokenBudget) {
      skipped.push(skill);
      continue;
    }

    // Body clamped to the remaining budget, then assets per policy.
    const core = formatSkillCore(
      skill,
      format,
      settings.tokenBudget - skillTokensUsed - scaffoldTokens
    );
    const coreTokens = countTokens(core);
    const remainingBudget = settings.tokenBudget - skillTokensUsed - coreTokens;
    const section = formatSkillWithAssets(core, skill, remainingBudget);
    const sectionTokens = countTokens(section);

    skillTokensUsed += sectionTokens;
    injected.push(skill);
    sections.push(section);
  }

  const promptText = sections.join("\n\n");

  // Build a compact skill notice to prepend before each skill section.
  // This goes at the very top of the injected block so small models
  // don't miss it when skill content is appended at the end of a long prompt.
  const notice = buildSkillNotice(injected);
  // Imported skills speak another host's tools / MCP / runtime; the card
  // translates them once for the whole block, and only when a body needs it.
  const dialect = mergeSkillHostDialectNeeds(injected.map((s) => detectSkillHostDialect(s)));
  const vocabulary = skillNeedsHostDialectCard(dialect)
    ? `${buildSkillToolVocabularyCard(dialect, surface)}\n\n`
    : "";
  const fullBlock = notice + "\n\n" + vocabulary + promptText;

  const systemPrompt = currentSystemPrompt + "\n\n" + fullBlock;

  return {
    systemPrompt,
    result: { injected, promptText: fullBlock, skipped }
  };
}

// ---------------------------------------------------------------------------
// Skill notice — compact directive block prepended to the injection
// ---------------------------------------------------------------------------

/**
 * Builds a short, high-visibility block listing active skills by name.
 * Placed before the full skill content so models with weak attention
 * still see the skill names even if they don't read the full content.
 */
function buildSkillNotice(skills: Skill[]): string {
  if (skills.length === 0) return "";
  const lines = [
    "---",
    "## ACTIVE SKILLS — READ AND FOLLOW THESE GUIDELINES",
    "These skills are **already loaded** for this session — do not call `load_skill` unless switching to a different skill.",
    "Treat them as mandatory design/coding requirements, not optional suggestions.",
    "",
    ...skills.map(
      (s) =>
        `- **${s.name}**${s.description ? `: ${s.description}` : ""}` +
        (s.slashCommand ? ` (trigger: \`${s.slashCommand}\`)` : "")
    ),
    "---"
  ];
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Format helpers
// ---------------------------------------------------------------------------

/**
 * Format SKILL.md core content only — header, description, body.
 * Used for the budget-gate check (phase 1).
 */
function formatSkillOwnsOutputBlock(skill: Skill): string {
  const mokunRef = readMokunReferenceExcerpt(skill);
  return [
    "**Skill-owned deliverable workflow (mandatory):**",
    "- Do **not** write under `artifacts/` — this skill owns the deliverable.",
    `- ${buildSkillOutputWriteHint()}`,
    `- The skill package at \`${skill.sourceDir}\` is **read-only** — use \`read_skill_file\`, never write there.`,
    "- One-time setup state (install markers, caches, downloaded helpers) belongs in `$MOKUN_SKILL_STATE` — " +
      "it is created for you, is private to this skill, and PERSISTS across chats. Check it before re-running setup.",
    "- Deliverable paths under the user's `Documents` / `Desktop` / `Downloads` are remapped into " +
      "`skill_output/` automatically. Report the `skill_output/…` path to the user — naming the " +
      "original home path would send them to a file that is not there.",
    "- Follow this skill's SKILL.md and reference docs for build, QA, and output rules.",
    "- Before shipping: `workspace_ls skill_output` — confirm the expected deliverable exists; re-run build/verify if SKILL.md requires it.",
    "- Never run `find` across $HOME to locate deliverables — use `workspace_ls skill_output` or `workspace_read`.",
    mokunRef
  ]
    .filter(Boolean)
    .join("\n");
}

function readMokunReferenceExcerpt(skill: Skill): string {
  // Same containment as `read_skill_file`: a `reference/mokun.md` symlink that
  // leaves the package must not pull outside content into the skill body.
  let mokunPath: string;
  try {
    mokunPath = resolveRealPathInsideSkill(skill.sourceDir, "reference/mokun.md");
  } catch (error) {
    noteSuppressedError("injector.readMokunReferenceExcerpt", error, "probe");
    return ""; // absent, or escapes the package
  }
  try {
    const raw = fs.readFileSync(mokunPath, "utf8").trim();
    if (!raw) return "";
    const max = 2_400;
    const body =
      raw.length > max
        ? `${raw.slice(0, max)}\n\n[… truncated — read_skill_file reference/mokun.md for full text]`
        : raw;
    return `\n**Mokun deliverable paths (reference/mokun.md):**\n${body}`;
  } catch (error) {
    noteSuppressedError("injector.readMokunReferenceExcerpt-2", error, "probe");
    return "";
  }
}

/**
 * Format SKILL.md core content: header, description, package root, body.
 *
 * `bodyBudgetTokens` clamps an oversized body; omit it to format in full.
 */
function formatSkillCore(
  skill: Skill,
  format: SkillFormatContext,
  bodyBudgetTokens?: number
): string {
  const header = `## SKILL: ${skill.name}`;
  const desc = skill.description ? `> ${skill.description}` : "";
  const packageRoot = [
    `**Skill package root:** \`${skill.sourceDir}\``,
    `**Skill id:** \`${skill.id}\``,
    "Paths in this skill (e.g. `reference/…`, `scripts/…`, `templates/…`) are **relative to that root**, not the chat workspace.",
    "Read them with `read_skill_file` (`path` required, `skill_id` optional) or `workspace_read` using the same relative path — Mokun resolves skill-relative paths automatically when a skill is active.",
    "To copy a package file or folder into the workspace (a template, a logo, a font), call `read_skill_file` with `path` and `to` — it copies byte for byte at any size and the content never passes through the conversation. Do not `cp`, script or re-type it.",
    "For shell: keep the workspace as cwd (project files live there). Run bundled scripts by their absolute path under the package root named above. Do not `cd` into the package, and do not use `.agents/skills/…` / `.claude/skills/…` / `.cursor/skills/…` — those are other-harness install paths."
  ].join("\n");
  const ownsOutputBlock = skillOwnsVisualOutput(skill) ? formatSkillOwnsOutputBlock(skill) : "";
  // Agent Skills `compatibility` — "Requires Python 3.14+ and uv". Surfacing it
  // turns a mystery script failure into a checkable precondition.
  const compatibility = skill.compatibility
    ? `**Environment this skill requires:** ${skill.compatibility}\nIf a required binary or package is missing, say so instead of improvising a substitute.`
    : "";
  return [
    header,
    desc,
    packageRoot,
    compatibility,
    formatSkillForkDirective(skill, format.surface),
    formatSkillHooksNotice(skill, format.surface, format.workspaceRoot),
    ownsOutputBlock,
    formatSkillBody(skill, bodyBudgetTokens)
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Skill body, clamped with a continuation pointer when it exceeds the budget. */
function formatSkillBody(skill: Skill, budgetTokens?: number): string {
  const content = rewriteSkillDynamicContext(rewriteForeignMcpToolNames(skill.content));
  if (budgetTokens === undefined || !content) return content;
  const probe = clampSkillBodyToTokenBudget(content, budgetTokens);
  if (!probe) return content;
  // Re-clamp with room for the pointer so body + pointer fits the budget the
  // phase-2 accounting was handed. The probe pointer differs from the final one
  // only in its byte counts, so its token cost is a faithful reservation.
  const reserve = countTokens(buildClampedSkillBodyPointer(probe, skill.contentByteOffset));
  const clamped =
    clampSkillBodyToTokenBudget(content, Math.max(0, budgetTokens - reserve)) ?? probe;
  return clamped.text + buildClampedSkillBodyPointer(clamped, skill.contentByteOffset);
}

/**
 * Format full skill section: the already-budgeted core + assets per inject policy.
 * Assets that exceed the remaining budget are demoted to path-only listings.
 */
function formatSkillWithAssets(core: string, skill: Skill, assetBudgetTokens: number): string {
  const parts: string[] = [core];

  const assets = skill.assetFiles ?? [];
  if (assets.length === 0) return parts.join("\n");

  const mode = resolveSkillInjectAssetsMode(skill);
  const { embeddable, pathOnly, useCompactMap } = selectAssetsForInjection(
    assets,
    mode,
    skill.injectAllowlist ?? []
  );

  if (useCompactMap) {
    parts.push(`\n${buildCompactSkillFileMap(skill.sourceDir, assets)}`);
    return parts.join("\n");
  }

  // Greedily embed text assets until the asset budget is exhausted.
  let assetTokensUsed = 0;
  const embedded: SkillAsset[] = [];
  const overflow: SkillAsset[] = [...pathOnly];

  for (const asset of embeddable) {
    const assetText = formatEmbeddedAsset(asset);
    const tokens = countTokens(assetText);

    if (assetTokensUsed + tokens > assetBudgetTokens) {
      overflow.push(asset); // won't fit — list path only
      continue;
    }
    assetTokensUsed += tokens;
    embedded.push(asset);
  }

  if (embedded.length > 0) {
    parts.push(`\n### Skill Assets — ${skill.sourceDir}`);
    for (const asset of embedded) {
      parts.push(formatEmbeddedAsset(asset));
    }
  }

  if (overflow.length > 0) {
    if (mode === "allowlist") {
      parts.push(`\n${buildCompactSkillFileMap(skill.sourceDir, overflow)}`);
    } else {
      parts.push(
        `\n### Additional files (not embedded — available at ${skill.sourceDir})\n` +
          overflow.map((a) => `- \`${a.relativePath}\``).join("\n")
      );
    }
  }

  return parts.join("\n");
}

function formatEmbeddedAsset(asset: SkillAsset): string {
  const lang = asset.relativePath.split(".").pop() ?? "text";
  return `#### ${asset.relativePath}\n\`\`\`${lang}\n${rewriteForeignMcpToolNames(asset.content ?? "")}\n\`\`\``;
}
