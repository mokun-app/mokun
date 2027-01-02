// ── What a client lists and searches ───────────────────────────────────────
// The session list of the project a client shows, and the chat / global search
// services built on it.
import {
  GlobalSearchService,
  listSessions,
  loadSession,
  SessionSearchService,
  listChatProjects,
  classifyChatSession,
  focusedProject,
  workspaceChangeFeed,
  workspaceSearchCandidates
} from "@mokun/runtime";
import type { FocusAudience } from "./focus-cell.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { scopeWorkingCopyRoot } from "./session-worktree-wiring.js";

/** A phone on the chat runtime sees every project's conversations; the Mac window one project's. */
function listsEveryProject(ctx: GuiRuntimeContext, audience: FocusAudience): boolean {
  return audience === "phone" && ctx.isChatMode;
}

/** The sessions a client lists for the project it shows. */
export function listFocusedProjectSessions(
  ctx: GuiRuntimeContext,
  audience: FocusAudience = "host",
  shownRoot: () => string = () => focusedProject(ctx).root
): ReturnType<typeof listSessions> {
  if (listsEveryProject(ctx, audience)) return listSessions();
  return listSessions(ctx.isChatMode ? shownRoot() : ctx.workspaceRoot);
}

/** What a client's chat search covers: its list, and on the phone only the chat runtime's own chats. */
function sessionSearchRows(ctx: GuiRuntimeContext, audience: FocusAudience = "host") {
  const everyProject = listsEveryProject(ctx, audience);
  return listFocusedProjectSessions(ctx, audience)
    .filter(
      (s) => !everyProject || classifyChatSession(s.workspaceRoot, ctx.configDir).kind === "chat"
    )
    .map((s) => ({
      id: s.id,
      ...(s.title !== undefined ? { title: s.title } : {}),
      messageCount: s.messageCount ?? 0
    }));
}

/** Builds the chat search and the search over everything, and puts both on `ctx`. */
export function setupSessionSearch(ctx: GuiRuntimeContext): void {
  ctx.sessionSearchService = new SessionSearchService({
    listSessions: () => sessionSearchRows(ctx),
    loadSession: (id: string) => {
      const session = loadSession(id);
      if (!session) return null;
      return {
        messages: session.messages.map(({ id, role, text, modelText }) => ({
          ...(typeof id === "string" ? { id } : {}),
          role,
          text,
          ...(typeof modelText === "string" ? { modelText } : {})
        }))
      };
    },
    embed: async (texts, kind) =>
      ctx.memoryService ? ctx.memoryService.embeddings.embed(texts, kind) : null
  });

  // Every chat project's chats, projects and artifacts; a code runtime adds
  // its own workspace's chats.
  ctx.globalSearchService = new GlobalSearchService({
    listProjects: () => listChatProjects(ctx.configDir),
    listSessions: () => listSessions(),
    searchSessions: (query, limit, sessions) =>
      ctx.sessionSearchService.search(query, limit, { sessions }),
    previewChat: (session) => ctx.sessionSearchService.previewOf(session),
    servedWorkspaceRoot: () => (ctx.isChatMode ? null : ctx.workspaceRoot),
    listWorkspaceFiles: async () => {
      if (ctx.isChatMode) return null;
      // The shown chat's own copy: a hit opens in the editor beside that chat.
      const root = ctx.sessionHost.hasFocus()
        ? (scopeWorkingCopyRoot(ctx, ctx.sessionHost.focused) ?? ctx.workspaceRoot)
        : ctx.workspaceRoot;
      const listed = await workspaceSearchCandidates(root, workspaceChangeFeed(root).revision);
      return { root, files: listed.files, truncated: listed.truncated };
    }
  });
}
