/**
 * The words of a turn group's chips ("Explored 12 files", "3 commands") in the
 * base language — the English source; every other language's table is typed
 * complete over these keys. Part of `StepProseKey` (`step-prose-en.ts`),
 * rendered by the same `render-phrase.ts`; counts stay args so each language
 * applies its own plural rule.
 */

import type { PhraseTemplate } from "./step-prose-en.js";

export const EXPLORE_PROSE_EN = {
  "explore.read": (a) => (a.count === 1 ? "Explored 1 file" : `Explored ${a.count} files`),
  "explore.searches": (a) => (a.count === 1 ? "1 search" : `${a.count} searches`),
  "explore.edited": (a) => (a.count === 1 ? "Edited 1 file" : `Edited ${a.count} files`),
  "explore.commands": (a) => (a.count === 1 ? "1 command" : `${a.count} commands`),
  "explore.history": (a) =>
    a.count === 1 ? "1 project history step" : `${a.count} project history steps`,
  "explore.files": (a) => (a.count === 1 ? "1 file" : `${a.count} files`),
  "explore.knowledge": (a) => `${a.count} knowledge`,
  "explore.browser": (a) => (a.count === 1 ? "1 browser step" : `${a.count} browser steps`),
  "explore.agents": (a) => (a.count === 1 ? "1 sub-agent" : `${a.count} sub-agents`),
  "explore.server": (a) =>
    a.count === 1 ? `${a.server}, 1 step` : `${a.server}, ${a.count} steps`,
  "explore.steps": (a) => (a.count === 1 ? "1 step" : `${a.count} steps`)
} satisfies Record<string, PhraseTemplate>;

export type ExploreProseKey = keyof typeof EXPLORE_PROSE_EN;

/** One language's explore prose, complete over every key. */
export type ExploreProseTable = { readonly [K in ExploreProseKey]: PhraseTemplate };

export const EXPLORE_PROSE_REQUIRED_ARGS: Partial<Record<ExploreProseKey, readonly string[]>> = {
  "explore.read": ["count"],
  "explore.searches": ["count"],
  "explore.edited": ["count"],
  "explore.commands": ["count"],
  "explore.history": ["count"],
  "explore.files": ["count"],
  "explore.knowledge": ["count"],
  "explore.browser": ["count"],
  "explore.agents": ["count"],
  "explore.server": ["server", "count"],
  "explore.steps": ["count"]
};
