/** Composer slash-command descriptors for discovered skills. */

import type { ComposerCommandHint } from "../contracts/composer-command-hint.js";
import type { DiscoveredSkillMeta } from "./lazy-loader.js";

/**
 * One hint per user-invocable skill . `user-invocable: false`
 * marks background knowledge the author does not want typed as a command; it
 * stays fully loadable by the model.
 */
export function skillCommandHints(metas: readonly DiscoveredSkillMeta[]): ComposerCommandHint[] {
  return metas
    .filter((meta) => meta.userInvocable !== false)
    .map((meta) => {
      const slash = (meta.slashCommand ?? `/${meta.id}`).trim().replace(/^\//, "");
      return {
        id: slash,
        label: meta.name,
        category: "Skill",
        detail: meta.description,
        instruction: `Use the load_skill tool to load "${meta.id}" before continuing, then follow the user's prose as the task.`,
        source: "skill" as const,
        skillId: meta.id,
        ...(meta.argumentHint ? { argumentHint: meta.argumentHint } : {})
      };
    });
}

/**
 * Model-invocable skills for Context Epoch `mokun/skill-catalog`, keyed by the
 * loadable id (`plugin:skill` for plugin skills) so two plugins shipping the
 * same name never render as identical entries. `disable-model-invocation`
 * skills stay out of the model's context entirely (user `/` only).
 * Deterministic, locale-independent id order; no bodies.
 */
export function skillCatalogEntries(
  visible: readonly DiscoveredSkillMeta[]
): Array<{ id: string; name: string; description: string }> {
  return visible
    .filter((m) => m.modelInvocable !== false)
    .map((m) => ({ id: m.id, name: m.name, description: m.description }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
