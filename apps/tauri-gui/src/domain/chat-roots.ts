/** The folders a chat has, as the snapshot names them. */

export interface ChatRoots {
  /** The project's folder: what the chat belongs to. */
  workspaceRoot: string | null;
  /** The chat's own copy of the project (its git worktree); null when it works in the project folder. */
  workingCopyRoot: string | null;
  /** Chat working folder (display only; the native grant owner sets it). */
  workingFolder: string | null;
}

export const NO_CHAT_ROOTS: ChatRoots = {
  workspaceRoot: null,
  workingCopyRoot: null,
  workingFolder: null
};

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

export function readChatRoots(data: Readonly<Record<string, unknown>>): ChatRoots {
  return {
    workspaceRoot: text(data.workspaceRoot),
    workingCopyRoot: text(data.workingCopyRoot),
    workingFolder: text(data.workingFolder)
  };
}

export function chatRootsOf(from: ChatRoots): ChatRoots {
  const { workspaceRoot, workingCopyRoot, workingFolder } = from;
  return { workspaceRoot, workingCopyRoot, workingFolder };
}

/** The folder whose files the chat reads and changes: every file surface beside the chat shows it. */
export function chatFilesRoot(
  roots: Pick<ChatRoots, "workspaceRoot" | "workingCopyRoot">
): string | null {
  return roots.workingCopyRoot ?? roots.workspaceRoot;
}
