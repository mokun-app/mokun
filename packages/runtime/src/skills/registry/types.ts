export type SkillRegistryProvider = "skills.sh";

/** One skill of the skills.sh directory: `namespace` is its source, `slug` its skill id there. */
export interface RegistrySkillSummary {
  provider: SkillRegistryProvider;
  id: string;
  /** The source the skill lives in: a GitHub `owner/repo`, or a domain for a well-known source. */
  namespace: string;
  slug: string;
  displayName: string;
  installs: number | null;
  /** The public GitHub repository an install clones; null when the source is not on GitHub. */
  gitUrl: string | null;
  webUrl: string;
}

/** One outside scanner's verdict on a skill, as skills.sh reports it. */
export interface RegistrySkillAudit {
  provider: string;
  status: "pass" | "warn" | "fail";
  summary: string;
}

export interface RegistrySkillDetail {
  namespace: string;
  slug: string;
  /** The `description` of the skill's SKILL.md; null when skills.sh holds no copy of it. */
  description: string | null;
  audits: RegistrySkillAudit[];
}

export interface RegistrySearchResult {
  skills: RegistrySkillSummary[];
  pagination: {
    currentPage: number;
    pageSize: number;
    totalPages: number;
    totalCount: number;
  };
}

export interface SkillInstallReviewFinding {
  severity: "info" | "warning" | "danger";
  code: string;
  message: string;
  path?: string;
}

export interface SkillInstallReview {
  findings: SkillInstallReviewFinding[];
  hasScripts: boolean;
  hasDangerousPatterns: boolean;
  fileCount: number;
}

export interface RegistryInstallProvenance {
  provider: SkillRegistryProvider;
  qualifiedName: string;
  gitUrl: string | null;
  installedAt: string;
}

export interface RegistryInstallResult {
  success: boolean;
  skillId?: string;
  skillName?: string;
  installPath?: string;
  /** Every installed skill when the source held several (first one included). */
  installedSkills?: Array<{ skillId: string; skillName: string; installPath: string }>;
  /** Installed ids another discovered skill already owns (that copy keeps precedence). */
  idCollisions?: Array<{ skillId: string; installPath: string; existingPath: string }>;
  scope?: "global" | "project";
  review?: SkillInstallReview;
  provenance?: RegistryInstallProvenance;
  error?: string;
}
