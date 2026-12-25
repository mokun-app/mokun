// The project an agent route addresses, resolved against the chat on screen.
import {
  findChatProject,
  readChatProjectIndex,
  SHARED_CHAT_PROJECT_ID,
  type AgentHomeParam
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "../gui-runtime-context.js";
import { focusedProject } from "../project-context.js";
import { sharedAgentProject, type AgentProject } from "@mokun/runtime";

/** The project a route addresses: the named chat project, `null` for none (the shared space), else the one on screen. */
export function resolveAgentProject(
  ctx: Pick<
    GuiRuntimeContext,
    "configDir" | "workspaceRoot" | "isChatMode" | "projects" | "sessionHost"
  >,
  projectId?: AgentHomeParam
): AgentProject {
  if (projectId === null) {
    return ctx.isChatMode ? sharedAgentProject(ctx) : { projectId: "", root: ctx.workspaceRoot };
  }
  if (projectId) {
    const record = findChatProject(ctx.configDir, projectId);
    if (!record) throw new Error(`Unknown project: ${projectId}`);
    return { projectId: record.id, root: record.rootPath };
  }
  if (!ctx.isChatMode) return { projectId: "", root: ctx.workspaceRoot };
  const root = focusedProject(ctx).root;
  const record = readChatProjectIndex(ctx.configDir).projects.find((p) => p.rootPath === root);
  return { projectId: record?.id ?? SHARED_CHAT_PROJECT_ID, root };
}
