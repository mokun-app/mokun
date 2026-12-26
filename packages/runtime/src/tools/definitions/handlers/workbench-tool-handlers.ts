/**
 * Tools over the session's workbench surfaces the user also sees: the
 * terminal panel (`read_terminal`), the browser pane (`browser`) and the
 * conversation outline (`mark_chapter`, `suggest_side_task`), `draft_email` and the chat cards
 * (`suggest_followups`, `show_places`).
 * One delegation point for the executor.
 */

import path from "node:path";
import { toolImageDeps } from "../../tool-result-vision.js";
import type { ImageAttachment } from "../../../image/types.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { handleBrowserPaneTool, pickBrowserPaneHost } from "./browser-pane-tool-handlers.js";
import { handleConversationOutlineTool } from "./conversation-outline-tool-handlers.js";
import { handleChatCardTool } from "./chat-card-tool-handlers.js";
import { handleEmailDraftTool } from "./email-draft-tool-handlers.js";
import { handleReadTerminalTool } from "./shell/user-terminal-read.js";
import type { LocalFileResolver } from "../../browser-pane/browser-pane-local-files.js";
import {
  resolveReadSandboxRoots,
  tryResolveGrantedReadPath,
  type WorkspaceGrant
} from "../../sandbox-roots.js";

export interface WorkbenchToolDeps {
  /** Roots whose shell managers hold the user's terminal panel, besides the tool's own root. */
  userTerminalRoots?: () => readonly string[];
  /** This session's persistent browser (the browser pane). */
  browserPane?: BrowserPaneHost;
  /** The host behind `engine: "chrome"` (the user's own browser), made on first use; a string says why there is none. */
  chromeBrowserPane?: () => BrowserPaneHost | string;
  /** The same host only when this chat already made it. */
  openedChromeBrowserPane?: () => BrowserPaneHost | undefined;
  /** Screenshot vision: same inputs the scan tools get from the executor. */
  sessionId?: string;
  attachImageFromPath?: (sessionId: string, sourcePath: string) => Promise<ImageAttachment>;
  keepToolImage?: (sessionId: string, sourcePath: string) => Promise<string>;
  getWarmTurnSurface?: () => { imagesAccepted?: boolean | undefined } | undefined;
}

/**
 * Local files the agent may open in the pane: what it may read (workspace and
 * granted folders, the read-path plane), with resources from that same root.
 */
export function grantedLocalFileResolver(
  workspaceRoot: string,
  grants: readonly WorkspaceGrant[]
): LocalFileResolver {
  const ctx = { workspaceRoot, grants };
  return (requested) => {
    const file = tryResolveGrantedReadPath(requested, ctx, { mustExist: true });
    if (!file) return null;
    const root = [workspaceRoot, ...resolveReadSandboxRoots(ctx)]
      .map((entry) => path.resolve(entry))
      .filter((entry) => file === entry || file.startsWith(entry + path.sep))
      .sort((a, b) => b.length - a.length)[0];
    return root ? { path: file, root } : null;
  };
}

/** Null when `name` is not a workbench tool. */
export async function handleWorkbenchTool(
  name: string,
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: WorkbenchToolDeps,
  grants: readonly WorkspaceGrant[] = []
): Promise<string | null> {
  if (name === "read_terminal") {
    return handleReadTerminalTool([workspaceRoot, ...(deps.userTerminalRoots?.() ?? [])], args);
  }
  const outline =
    handleConversationOutlineTool(name, args) ??
    handleEmailDraftTool(name, args) ??
    handleChatCardTool(name, args);
  if (outline !== null) return outline;
  if (name !== "browser") return null;
  const picked = pickBrowserPaneHost(args, {
    pane: deps.browserPane,
    chrome: deps.chromeBrowserPane,
    openedChrome: deps.openedChromeBrowserPane
  });
  if ("answer" in picked) return picked.answer;
  const { other } = picked;
  return (
    (await handleBrowserPaneTool(name, args, picked.host, {
      workspaceRoot,
      resolveLocalFile: grantedLocalFileResolver(workspaceRoot, grants),
      ...(other ? { otherBrowser: () => other } : {}),
      ...toolImageDeps(deps, deps.sessionId),
      ...(deps.keepToolImage ? { keepToolImage: deps.keepToolImage } : {})
    })) ?? null
  );
}
