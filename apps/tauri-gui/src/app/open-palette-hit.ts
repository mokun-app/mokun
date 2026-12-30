import { shellCanvasOpened } from "../application/app-shell-store.js";
import { paletteOpenPlan, type SearchHit } from "../features/search/search-palette-model.js";
import { openDeliverable } from "../infrastructure/tauri/desktop-bridge.js";
import { focusChat, showProject, type OpenChatContext } from "./open-chat-hit.js";
import type { SearchPaletteInput } from "./use-search-palette.js";

/** Choosing a project or file row (chat rows go through `openChatHit`). */
export function openOtherHit(
  context: OpenChatContext,
  input: SearchPaletteInput,
  hit: SearchHit
): void {
  const plan = paletteOpenPlan(hit, {
    activeProjectId: context.inChatTab ? input.activeProjectId : null,
    displayedSessionId: context.displayedSessionId
  });
  if (plan.kind === "project") {
    const project = input.commands.projects.find((entry) => entry.id === plan.projectId);
    // A chat project opens as its home; a design (and any other project) is shown as it was.
    if (project && !project.design && !project.isSharedChatSpace) {
      context.toChatTab();
      input.destinations.openProjectHome(plan.projectId);
    } else showProject(context, plan.projectId);
  } else if (plan.kind === "file") {
    input.destinations.leave();
    input.workbench.workspaceFiles.openEditorFile(plan.path);
  } else if (plan.kind === "artifact") {
    const { entry } = plan;
    if (plan.plan.kind === "canvas") {
      input.destinations.leave();
      input.workbench.openCanvasArtifact(entry.path);
    } else if (plan.plan.kind === "chat") {
      const { sessionId, projectId } = plan.plan;
      // Pin the Canvas on that chat first: it shows once the chat is focused.
      input.setShell((prev) => shellCanvasOpened(prev, sessionId, entry.path));
      focusChat(context, sessionId, projectId);
    } else {
      void openDeliverable(entry.absolutePath).catch(() => {});
    }
  }
}
