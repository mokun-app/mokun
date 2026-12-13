/** The installed skills an agent definition may list, as the editor's picker reads them. */

import { isRecord } from "./is-record.js";
import { text } from "./agents.js";

/** An installed skill the editor offers: the id a definition stores and the name a person reads. */
export interface AgentSkillChoice {
  id: string;
  name: string;
}

/** A `listSkills` result as the choices of the skills picker; entries without an id are dropped. */
export function readSkillChoices(result: unknown): AgentSkillChoice[] | null {
  if (!isRecord(result) || !Array.isArray(result.skills)) return null;
  return result.skills.flatMap((entry): AgentSkillChoice[] => {
    const id = isRecord(entry) ? text(entry.id) : undefined;
    if (!isRecord(entry) || !id) return [];
    return [{ id, name: text(entry.name) ?? id }];
  });
}
