import { handleProjectMapTool } from "../../../agent/project-map/project-map-tool.js";

export async function handleProjectMapToolCall(
  name: string,
  workspaceRoot: string,
  args: Record<string, unknown>
): Promise<string | null> {
  if (name !== "project_map") return null;
  return handleProjectMapTool(workspaceRoot, args);
}
