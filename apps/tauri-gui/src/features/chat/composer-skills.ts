import { isRecord } from "../../domain/is-record.js";

/** Names of the skills the runtime reports as working in the live turn (`activeSkills` state scalar). */
export function liveSkillNames(activeSkills: unknown): string[] {
  if (!Array.isArray(activeSkills)) return [];
  return activeSkills.flatMap((entry) =>
    isRecord(entry) && typeof entry.name === "string" && entry.name.length > 0 ? [entry.name] : []
  );
}
