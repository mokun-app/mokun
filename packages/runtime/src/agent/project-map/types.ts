export const PROJECT_MAP_JSON_REL = ".mokun/project-map.json";
export const PROJECT_MAP_MD_REL = ".mokun/project-map.md";

/** Disk facts plus forbidden paths; intended files live in the conversation's workplan layout. */
export type ProjectMapEntryStatus = "exists" | "forbidden";

export interface ProjectMapPackage {
  /** Package name from package.json when available */
  name: string;
  /** Relative path from workspace root, e.g. packages/host */
  root: string;
  stack?: string;
}

export interface ProjectMapEntry {
  /** Normalized relative path (forward slashes, no leading ./) */
  path: string;
  status: ProjectMapEntryStatus;
  /** Stable semantic id — e.g. auth.login, app.middleware, db.schema */
  role?: string;
  note?: string;
  /** Monorepo package root when path belongs to a workspace package */
  package?: string;
}

export interface ProjectMapConventions {
  naming?: string[];
  forbiddenPaths?: string[];
  /** role -> canonical relative path */
  canonicalPaths?: Record<string, string>;
}

export interface ProjectMap {
  version: 1;
  updatedAt: string;
  stack?: string;
  conventions: ProjectMapConventions;
  entries: ProjectMapEntry[];
  /** Populated for pnpm/npm/yarn monorepos */
  packages?: ProjectMapPackage[];
}

export function createEmptyProjectMap(stack?: string): ProjectMap {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    ...(stack ? { stack } : {}),
    conventions: {},
    entries: []
  };
}
