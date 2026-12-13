export type SkillRegistryProvider = "smithery";

export interface RegistrySkillSummary {
  provider: SkillRegistryProvider;
  id: string;
  namespace: string;
  slug: string;
  qualifiedName: string;
  displayName: string;
  description: string;
  categories: string[];
  servers: string[];
  gitUrl: string | null;
  verified: boolean;
  externalStars: number | null;
  totalActivations: number | null;
  qualityScore: number | null;
  webUrl: string;
}

export interface RegistrySkillDetail extends RegistrySkillSummary {
  prompt: string | null;
  uniqueUsers: number | null;
  createdAt: string;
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
