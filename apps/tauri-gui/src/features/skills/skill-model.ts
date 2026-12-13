/**
 * Installed-skill wire model (`listSkills` rows) and the action port the
 * Skills view consumes. Parsing is defensive: malformed rows are dropped.
 */

import type { SkillFileContent, SkillFileNode } from "./skill-files-model.js";

export interface SkillEntry {
  id: string;
  name: string;
  description: string;
  slashCommand?: string;
  source?: string;
}

export interface SkillActions {
  list: () => Promise<SkillEntry[]>;
  /** Canonical `deleteSkill` IPC (built-ins refuse in the runtime owner). */
  deleteSkill: (id: string) => Promise<boolean>;
  /** `listSkillFiles` / `readSkillFile` (Swift `SkillDetailView`); absent = no detail view. */
  listFiles?: (id: string) => Promise<SkillFileNode[]>;
  readFile?: (id: string, relativePath: string) => Promise<SkillFileContent | null>;
}

export function readSkillEntry(value: unknown): SkillEntry | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || record.id.length === 0) return null;
  if (typeof record.name !== "string" || typeof record.description !== "string") return null;
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    ...(typeof record.slashCommand === "string" ? { slashCommand: record.slashCommand } : {}),
    ...(typeof record.source === "string" ? { source: record.source } : {})
  };
}

export interface SkillImportResult {
  success: boolean;
  skillName?: string;
  error?: string;
}
