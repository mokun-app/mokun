/** A skill as the Skills pane lists it. */
export interface SkillWireRow {
  id: string;
  name: string;
  description: string;
  slashCommand?: string;
  source?: string;
  mode?: string;
  priority?: string;
}

/** One skill with its body and package location. */
export interface SkillWireDetail extends SkillWireRow {
  content: string;
  sourceDir?: string;
  filePath?: string;
  references?: string[];
}

/** What installing a skill package reports back. */
export interface SkillInstallWireResult {
  success: boolean;
  skillId?: string;
  skillName?: string;
  installPath?: string;
  scope?: "global" | "project";
  installedSkills?: Array<{ skillId: string; skillName: string; installPath: string }>;
  skippedSkills?: Array<{ path: string; error: string }>;
  error?: string;
}
