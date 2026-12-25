import path from "node:path";

import type { IpcServerDeps } from "../ipc-server-deps.js";

/** The project a project-addressed call names: `projectId`, else the one this runtime serves; null when unknown. */
export function projectRootOfArgs(
  deps: Pick<IpcServerDeps, "listProjects" | "workspaceRoot">,
  args: Record<string, unknown>
): string | null {
  const projectId = typeof args.projectId === "string" ? args.projectId.trim() : "";
  const served = path.resolve(deps.workspaceRoot);
  const project = (deps.listProjects?.() ?? []).find((candidate) =>
    projectId ? candidate.id === projectId : path.resolve(candidate.workspaceRoot) === served
  );
  return project ? path.resolve(project.workspaceRoot) : null;
}
