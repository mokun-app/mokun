import { isHarnessOwnedPath } from "../../workspace/harness-owned-paths.js";
import { findEntryByPath } from "./project-map-store.js";
import type { ProjectMap } from "./types.js";
import { normalizeProjectPath } from "./path-roles.js";
import { inferRoleForStack } from "./stack-profiles.js";
import {
  findEntryByScopedRole,
  packageRootForPath,
  resolveCanonicalPath
} from "./project-map-scope.js";

const MAP_GUARD_TOOLS = new Set(["workspace_create"]);

export interface ProjectMapWriteValidation {
  message?: string;
  /**
   * Why the map emitted guidance. Map state is model-authored planning context,
   * not a write firewall; callers must surface this as advisory guidance and
   * leave completion correctness to the project-map/QA checks.
   */
  reason?: "forbidden" | "canonical";
}

function matchesForbiddenPattern(relPath: string, pattern: string): boolean {
  const p = normalizeProjectPath(relPath);
  const norm = normalizeProjectPath(pattern);
  if (norm.endsWith("/**")) {
    const prefix = norm.slice(0, -3);
    return p === prefix || p.startsWith(`${prefix}/`);
  }
  if (norm.includes("*")) {
    const re = new RegExp(`^${norm.replace(/\*\*/g, ".*").replace(/\*/g, "[^/]*")}$`);
    return re.test(p);
  }
  return p === norm;
}

function stackForPath(map: ProjectMap, relPath: string): string | undefined {
  const pkgRoot = packageRootForPath(map, relPath);
  if (pkgRoot) {
    return map.packages?.find((item) => item.root === pkgRoot)?.stack ?? map.stack;
  }
  return map.stack;
}

export function buildProjectMapGuidanceMessage(details: string): string {
  return `[PROJECT MAP GUIDANCE] ${details} Read \`.mokun/project-map.md\` for the recorded layout. Writes remain allowed; completion checks validate the resulting tree.`;
}

export function validateProjectMapWrite(input: {
  map: ProjectMap | null;
  workspaceRoot: string;
  tool: string;
  relPath: string;
}): ProjectMapWriteValidation {
  const { map, tool, relPath } = input;
  // The map records the project's layout; Mokun's own folder is not part of it.
  if (!map || !MAP_GUARD_TOOLS.has(tool) || isHarnessOwnedPath(relPath)) {
    return {};
  }

  const p = normalizeProjectPath(relPath);
  const entry = findEntryByPath(map, p);
  const stackId = stackForPath(map, p);
  const packageRoot = packageRootForPath(map, p);

  if (entry?.status === "forbidden") {
    return {
      reason: "forbidden",
      message: buildProjectMapGuidanceMessage(
        `\`${p}\` is marked **forbidden** in the project map.`
      )
    };
  }

  for (const forbidden of map.conventions.forbiddenPaths ?? []) {
    if (matchesForbiddenPattern(p, forbidden)) {
      const message = buildProjectMapGuidanceMessage(
        `\`${p}\` matches a discouraged pattern \`${forbidden}\` — prefer an alternative layout; run \`workspace_verify_project\` with checks: ["contract"] if you diverge.`
      );
      return {
        reason: "forbidden",
        message
      };
    }
  }

  const isNewFile = tool === "workspace_create";

  const role = entry?.role ?? inferRoleForStack(p, stackId);
  if (role && isNewFile) {
    const canonical = resolveCanonicalPath(map, role, packageRoot);
    const roleHolder = findEntryByScopedRole(map, role, packageRoot);
    if (canonical && normalizeProjectPath(canonical) !== p && !roleHolder) {
      const message = buildProjectMapGuidanceMessage(
        `Role \`${role}\` is usually at \`${canonical}\`. Prefer that path over \`${p}\` unless the task requires a different layout.`
      );
      return {
        reason: "canonical",
        message
      };
    }
    if (roleHolder && roleHolder.path !== p) {
      const message = buildProjectMapGuidanceMessage(
        `Role \`${role}\` is already held by \`${roleHolder.path}\` (${roleHolder.status}); \`${p}\` would be a second file in that role.`
      );
      return {
        reason: "canonical",
        message
      };
    }
  }

  return {};
}
