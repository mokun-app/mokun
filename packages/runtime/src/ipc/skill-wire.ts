/** A skill as the Skills pane lists it. */
export interface SkillWireRow {
  id: string;
  name: string;
  description: string;
  slashCommand?: string;
  source?: string;
  mode?: string;
  priority?: string;
  /** Whose skill this is: the app's (installed for every project) or the listed project's own. */
  scope: "global" | "project";
  /** False iff the addressed project switched this skill off; absent in the app's own list. */
  projectEnabled?: boolean;
}

/** One skill with its body and package location. */
export interface SkillWireDetail extends Omit<SkillWireRow, "scope" | "projectEnabled"> {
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
