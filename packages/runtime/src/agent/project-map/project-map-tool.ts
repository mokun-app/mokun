import { coerceStringArray } from "../dialect/tool-arg-json.js";
import {
  loadProjectMap,
  saveProjectMap,
  syncProjectMapFromDisk,
  upsertEntry
} from "./project-map-store.js";
import { packageForPath } from "./monorepo-discovery.js";
import { normalizeProjectPath } from "./path-roles.js";
import {
  formatConsistencyReport,
  runProjectMapConsistencyCheck
} from "./project-map-consistency.js";
import { sanitizeMapPath } from "./map-path-sanitizer.js";
import { formatProjectMapPrompt } from "./project-map-bootstrap.js";
import type { ProjectMap } from "./types.js";

export interface ProjectMapToolArgs {
  action?: string;
  paths?: unknown;
  package?: string;
  note?: string;
}

function parsePaths(
  args: ProjectMapToolArgs,
  workspaceRoot: string
): { paths: string[]; rejected: Array<{ path: string; reason: string }> } {
  const inputPaths = coerceStringArray(args.paths, 500);
  if (inputPaths.length === 0) return { paths: [], rejected: [] };
  const paths: string[] = [];
  const rejected: Array<{ path: string; reason: string }> = [];
  const seen = new Set<string>();
  for (const item of inputPaths) {
    const result = sanitizeMapPath(item, workspaceRoot);
    if (!result.path) {
      rejected.push({ path: item, reason: result.reason ?? "invalid" });
      continue;
    }
    if (seen.has(result.path)) continue;
    seen.add(result.path);
    paths.push(result.path);
  }
  return { paths, rejected };
}

function statusReport(map: ProjectMap | null): string {
  if (!map) {
    return JSON.stringify({
      ok: true,
      active: false,
      message: "Project map not enabled for this workspace."
    });
  }
  const promptLines = formatProjectMapPrompt(map).split("\n");
  return JSON.stringify({
    ok: true,
    active: true,
    stack: map.stack,
    packages: map.packages ?? [],
    entry_counts: {
      exists: map.entries.filter((e) => e.status === "exists").length,
      forbidden: map.entries.filter((e) => e.status === "forbidden").length
    },
    prompt_excerpt: promptLines.slice(0, 18).join("\n")
  });
}

async function forbidPaths(
  workspaceRoot: string,
  current: ProjectMap,
  args: ProjectMapToolArgs,
  action: string
): Promise<string> {
  let map = current;
  const { paths, rejected } = parsePaths(args, workspaceRoot);
  if (paths.length === 0) {
    return JSON.stringify({
      ok: false,
      error: "Provide paths[] to forbid.",
      ...(rejected.length > 0 ? { rejected } : {})
    });
  }
  const explicitPackage =
    typeof args.package === "string" ? normalizeProjectPath(args.package) : "";
  const note = typeof args.note === "string" ? args.note.trim() : "";
  for (const relPath of paths) {
    const pkg =
      explicitPackage || (map.packages ? packageForPath(map.packages, relPath)?.root : undefined);
    map = upsertEntry(map, {
      path: relPath,
      status: "forbidden",
      ...(pkg ? { package: pkg } : {}),
      ...(note ? { note } : {})
    });
  }
  await saveProjectMap(workspaceRoot, map);
  return JSON.stringify({
    ok: true,
    action,
    updated: paths,
    ...(rejected.length > 0 ? { rejected } : {}),
    message: `Registered ${paths.length} path(s) as forbidden.`
  });
}

export async function handleProjectMapTool(
  workspaceRoot: string,
  args: ProjectMapToolArgs
): Promise<string> {
  const action = typeof args.action === "string" ? args.action.trim().toLowerCase() : "status";
  let map = loadProjectMap(workspaceRoot);
  if (!map && action !== "status") {
    return JSON.stringify({
      ok: false,
      error:
        "No project map yet. Start a large or greenfield task to bootstrap `.mokun/project-map.json`."
    });
  }

  if (action === "status") return statusReport(map);

  if (!map) return JSON.stringify({ ok: false, error: "Project map missing." });

  if (action === "forbid") return forbidPaths(workspaceRoot, map, args, action);

  if (action === "sync") {
    map = await syncProjectMapFromDisk(workspaceRoot, map);
    await saveProjectMap(workspaceRoot, map);
    return JSON.stringify({
      ok: true,
      action: "sync",
      exists: map.entries.filter((e) => e.status === "exists").length
    });
  }

  if (action === "check") {
    map = await syncProjectMapFromDisk(workspaceRoot, map);
    await saveProjectMap(workspaceRoot, map);
    const issues = await runProjectMapConsistencyCheck({ workspaceRoot, map });
    return formatConsistencyReport(issues);
  }

  return JSON.stringify({
    ok: false,
    error: `Unknown action "${action}". Use status, forbid, sync, or check.`
  });
}
