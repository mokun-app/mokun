/**
 * Ephemeral per-turn directives for active skills — generic path/tool guidance
 * for skills that own their deliverable (`owns_output`).
 */

import type { StoreMessage } from "../agent/store/agent-store.js";
import { skillOwnsVisualOutput, type SkillOutputPolicyInput } from "./skill-output-policy.js";

export interface SkillTurnDirectiveInput {
  activeSkills: SkillOutputPolicyInput[];
  messages: StoreMessage[];
  hasDocumentAttachments: boolean;
}

function ownsVisualSkill(activeSkills: SkillOutputPolicyInput[]): boolean {
  return activeSkills.some(skillOwnsVisualOutput);
}

export function buildSkillTurnDirectives(input: SkillTurnDirectiveInput): string | null {
  if (input.activeSkills.length === 0) return null;

  const visual = ownsVisualSkill(input.activeSkills);
  const lines: string[] = [
    "---",
    "## ACTIVE SKILL TURN DIRECTIVES",
    "Skills whose `[skill body: …]` block is in this conversation are **already loaded** (via `load_skill` or a `/` command) — do **not** call `load_skill` unless switching to a different skill.",
    "Follow those skill bodies precisely."
  ];

  if (visual) {
    lines.push(
      "",
      "**Skill-owned deliverable order:**",
      "1. Follow the active skill's SKILL.md — treat its reference router as a **lookup**, not a checklist. Do **not** preload every `reference/*.md`.",
      "2. Write **new HTML deliverables** under `skill_output/` in this chat workspace — not `artifacts/`, not ad-hoc folders (`design-demos/`, `marketing-*/`, …), and not inside the installed skill package. Mokun blocks off-scope HTML creates and redirects to `skill_output/`.",
      "3. Use `read_skill_file` for skill-package paths; use `workspace_replace` for files in the chat workspace.",
      '4. `"$MOKUN_SKILL_OUTPUT"` points at this chat\'s `skill_output/` (quote it in shell: the path holds spaces).',
      "5. Locate deliverables with `workspace_ls skill_output` — do not run broad `find` across $HOME.",
      "6. Mokun path rules for owns_output skills are already in the skill body (and any `reference/mokun.md` excerpt) — do **not** re-read `reference/mokun.md` unless that excerpt is missing.",
      "7. **Blocking choices:** if the skill needs several user decisions, call `request_user_input` **once** with a `questions` array (one decision per item, 2–4 options each). The UI asks them sequentially in the same pause and returns all answers together — do not re-ask across multiple tool calls unless a later answer unlocks a new decision. Never dump a numbered questionnaire into one question string.",
      "8. **Skill vocabulary:** when the skill ships its own markup (components, templates, icons), copy it and fill text — do not invent markup. The skill's own build or check script is the authority on that vocabulary.",
      "9. **Before finishing:** confirm expected output exists (`workspace_ls skill_output`). If a skill script printed a `--- MOKUN LLM RECOVERY ---` block with `BLOCKING` items, fix the source and rerun that script before done; follow the skill's own rules for advisory items and for when to stop and report."
    );

    if (input.hasDocumentAttachments) {
      lines.push(
        "",
        "**Source documents attached:** when the skill or user requires faithful reproduction, keep attached document text verbatim — do not translate or paraphrase unless explicitly asked."
      );
    }
  }

  lines.push("---");
  return lines.join("\n");
}
