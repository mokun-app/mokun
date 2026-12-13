/**
 * The palette's client-side groups (pure): the user's automations from the
 * agents listing and the Settings rows from the settings search index. Both
 * are matched like the command list — every query word must occur — never
 * ranked by the runtime. "Ask Mokun" has no matcher: it is the query itself.
 */

import type { AgentView } from "../../domain/agents.js";
import { findSettingsNavEntry, type SettingsCategoryId } from "../settings/settings-categories.js";
import { settingsSearchHits } from "../settings/settings-search-index.js";
import { queryWords } from "./search-palette-model.js";

/** Rows of the Automations and the Settings group. @provenance design */
const EXTRA_GROUP_CAP = 3;

/** A Settings row the palette opens at its category. */
export interface SettingRef {
  id: string;
  category: SettingsCategoryId;
  title: string;
  /** The category's title: where the row lives. */
  place: string;
}

/** The first automations whose title, handle or description holds every query word. */
export function matchingAutomations(agents: readonly AgentView[], query: string): AgentView[] {
  const words = queryWords(query);
  if (words.length === 0) return [];
  return agents
    .filter((agent) => {
      const blob = `${agent.title} ${agent.name} ${agent.description}`.toLocaleLowerCase();
      return words.every((word) => blob.includes(word));
    })
    .slice(0, EXTRA_GROUP_CAP);
}

/** The first Settings rows matching the query, among the categories this build offers. */
export function matchingSettings(
  query: string,
  allowed: readonly SettingsCategoryId[]
): SettingRef[] {
  return settingsSearchHits(query, allowed)
    .slice(0, EXTRA_GROUP_CAP)
    .map((hit) => ({
      id: hit.id,
      category: hit.category,
      title: hit.title,
      place: findSettingsNavEntry(hit.category)?.label ?? ""
    }));
}
