import { handleWorkplanToolCall as handleWorkplanTool } from "../../../agent/workplan/tool.js";
import { handleProjectMapTool } from "../../../agent/project-map/project-map-tool.js";

export async function handleWorkplanToolCall(
  name: string,
  workspaceRoot: string,
  args: Record<string, unknown>,
  /** The calling conversation: its plan is its own; the project map is the project's. */
  sessionId: string
): Promise<string | null> {
  if (name !== "workplan") return null;
  const scope = typeof args.scope === "string" ? args.scope.trim().toLowerCase() : "workplan";
  if (scope === "project_map") {
    const action = typeof args.action === "string" ? args.action.trim().toLowerCase() : "status";
    if (!["status", "forbid", "sync", "check"].includes(action)) {
      return JSON.stringify({
        ok: false,
        error: `Unknown action "${action}" for scope="project_map". Use status, forbid, sync, or check.`
      });
    }
    return handleProjectMapTool(workspaceRoot, args);
  }
  if (scope !== "workplan") {
    return JSON.stringify({
      ok: false,
      error: `Unknown workplan scope "${scope}". Use scope="workplan" or scope="project_map".`
    });
  }
  return handleWorkplanTool(name, { workspaceRoot, sessionId }, args);
}
