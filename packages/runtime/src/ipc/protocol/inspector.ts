import type { GitRevertResult } from "../../tools/git/git-revert.js";
import type { GitHistory, GitHistoryDetail } from "../workspace-git-history.js";
import type { GitCommitFiles, GitCommitResult } from "../workspace-git-commit.js";
import type { TextMatches } from "../../tools/ripgrep-text-matches.js";
import type { WorkspaceFileRoot } from "../explorer-root.js";

export interface IpcInspectorMethods {
  // Workspace inspector
  /**
   * Start one terminal tab: the user's interactive login shell on a PTY in the
   * workspace root (unsandboxed, no timeout). Local clients only.
   */
  startInspectorShellTask: {
    params: { cols?: number; rows?: number };
    result: {
      success: boolean;
      taskId?: string;
      command?: string;
      status?: string;
      pty?: boolean;
      cols?: number;
      rows?: number;
      error?: string;
    };
  };
  readInspectorShellTask: {
    /** `waitMs`: hold the answer until output past `offset`, exit, or the wait ran out. */
    params: { taskId?: string; offset?: number; waitMs?: number };
    result: {
      success: boolean;
      taskId?: string;
      status?: string;
      /** Raw terminal bytes (escape sequences intact) from `offset` on. */
      output?: string;
      /** Absolute offset for the next read (pass it back as `offset`). */
      nextOffset?: number;
      outputTruncated?: boolean;
      exitCode?: number | null;
      signal?: string | null;
      acceptsStdin?: boolean;
      needsInput?: boolean;
      error?: string;
    };
  };
  /**
   * Background-task panel inventory: every shell task of this workspace the
   * manager still holds (running + settled), newest first. `origin` groups the
   * model's background work beside the user's own terminal lanes.
   */
  listInspectorShellTasks: {
    params: { origin?: "exec" | "start" | "inspector" };
    result: {
      success: boolean;
      tasks?: Array<{
        taskId: string;
        command: string;
        status: string;
        origin: "exec" | "start" | "inspector";
        startedAtMs: number;
        endedAtMs?: number;
        pid?: number;
        exitCode?: number | null;
        signal?: string | null;
        pty: boolean;
        interactive: boolean;
      }>;
      error?: string;
    };
  };
  writeInspectorShellTask: {
    /** Raw key input, written as typed (no newline is added). */
    params: { taskId?: string; input?: string };
    result: { success: boolean; bytesWritten?: number; error?: string };
  };
  killInspectorShellTask: {
    params: { taskId?: string };
    result: { success: boolean; error?: string };
  };
  resizeInspectorShellTask: {
    params: { taskId?: string; cols?: number; rows?: number };
    result: { success: boolean; cols?: number; rows?: number; error?: string };
  };
  /**
   * Working-tree changes (status + one patch per file). A full answer carries
   * `revision`, a fingerprint of the tree; sending it back as `ifRevisionNot`
   * turns a poll into `{unchanged:true, revision}` without patches when
   * nothing changed. Clients that omit it always get the full list.
   *
   * The result carries `repo`: false when the workspace is not inside a git
   * work tree (then `files` is empty and `revision` is ""), so clients need
   * not probe `.git` themselves.
   *
   * `sessionId` names the chat whose working copy is meant (a worktree chat has
   * its own); without it the project folder is. The discards take it alike.
   */
  loadWorkspaceGitChanges: {
    params: { ifRevisionNot?: string; sessionId?: string } | undefined;
    result: unknown;
  };
  /** What a commit can hold: every uncommitted file below the folder the chat works in (`ipc/workspace-git-commit.ts`). */
  loadGitCommitFiles: { params: undefined; result: GitCommitFiles };
  /**
   * A commit message for these files, drafted by the chat's model. Commits
   * nothing. `reason` says why there is no draft (a turn is running, no model).
   */
  draftGitCommitMessage: {
    params: { paths: string[] };
    result: { success: true; message: string } | { success: false; reason: string };
  };
  /** Commits exactly these files under this message. `identityMissing`: git knows no author. */
  commitGitFiles: { params: { paths: string[]; message: string }; result: GitCommitResult };
  /** The commits of the branch the chat works on, a page at a time (`ipc/workspace-git-history.ts`). */
  loadGitHistory: { params: { query?: string; skip?: number } | undefined; result: GitHistory };
  /** One of them with its files. `about` is the text a client attaches when the user asks about it. */
  loadGitHistoryCommit: { params: { id: string }; result: GitHistoryDetail };
  /** Takes a commit back in a new one; on any failure the working copy is as before. */
  revertGitCommit: {
    params: { id: string };
    result: GitRevertResult | { success: false; reason: "running"; error: string };
  };
  /**
   * Git strip actions (commit / push / PR / fix CI): the runtime words the
   * request and submits it to the chat like a typed message
   * (`ipc/git-strip-actions.ts`).
   */
  runGitStripAction: {
    params: { action: "commit" | "commit_push" | "create_pr" | "create_draft_pr" | "fix_ci" };
    result: { success: boolean; reason?: string };
  };
  /** Start a `suggest_side_task` chip as a new background conversation. */
  startSideTask: {
    params: { messageId: string };
    result: { success: boolean; sessionId?: string; reason?: string };
  };
  dismissSideTask: { params: { messageId: string }; result: { success: boolean; reason?: string } };
  /**
   * The user's edit of a `draft_email` card: normalized, stored on the tool
   * row's presentation (never model history) with a fresh `mailtoUrl`.
   */
  updateEmailDraft: {
    params: {
      messageId: string;
      draft: { to: string[]; cc: string[]; bcc: string[]; subject: string; body: string };
    };
    result: { success: boolean; mailtoUrl?: string; reason?: string };
  };
  /**
   * Coordinates for a `show_places` card (`agent/presentation/place-geocoder.ts`),
   * in the order of `presentation.places.places` (`null`: not located). Nothing
   * is stored on the message; `disabled` is the `mapLookupOnline` setting off.
   */
  resolvePlaces: {
    params: { messageId: string };
    result: {
      success: boolean;
      coordinates?: Array<{ lat: number; lng: number } | null>;
      /** Typically "disabled", "not_found" or "unavailable". */
      reason?: string;
    };
  };
  /**
   * Depth-limited workspace file listing for GUI file trees; pages nest
   * via `path`, `truncated` means descend. Read is byte-capped UTF-8 with
   * binary refusal (see `ipc/workspace-files.ts`).
   *
   * `root` (here and on `readWorkspaceFile`, `searchWorkspaceFiles`,
   * `workspaceFileOperation`) picks the folder the paths are relative to:
   * `"workspace"` (default), `"working-copy"`, the folder a code chat works in
   * instead of it (snapshot `workingCopyRoot`), or `"working-folder"`, the
   * chat's attached folder (see `workingFolderStatus`). It is an enum, never a
   * path; a folder the chat does not have fails the call. Send the displayed chat's envelope
   * `sessionId`.
   */
  listWorkspaceFiles: {
    params: { path?: string; depth?: number; includeHidden?: boolean; root?: WorkspaceFileRoot };
    result: {
      success: boolean;
      root?: string;
      entries?: Array<{
        path: string;
        name: string;
        isDirectory: boolean;
        size: number;
        modifiedAtMs: number;
      }>;
      truncated?: boolean;
      error?: string;
    };
  };
  /**
   * `encoding: "base64"` returns raw bytes (`contentBase64` + `mimeType`) for
   * previews of binary files (images, PDFs) instead of refusing them.
   */
  readWorkspaceFile: {
    params: {
      path: string;
      maxBytes?: number;
      encoding?: "utf8" | "base64";
      root?: WorkspaceFileRoot;
    };
    result: {
      success: boolean;
      path?: string;
      content?: string;
      contentBase64?: string;
      mimeType?: string;
      sizeBytes?: number;
      modifiedAtMs?: number;
      truncated?: boolean;
      error?: string;
      /** A refusal a client treats differently (no such file, binary content); branch on this. */
      reason?: import("../workspace-files.js").ReadWorkspaceFileRefusal;
    };
  };
  /**
   * Paged PDF of a Word / Excel / PowerPoint file (the Office render chain) or
   * of a PDF itself (`engine: "pdf"`) for the inline preview and the Canvas.
   * `pdfPath` is a host path — local clients only.
   */
  renderDocumentPreview: {
    /** `images`: 1-based pages to return as PNG (≤ 8 per request, long edge 1280) — clients without a PDF view (Tauri). */
    params: { path: string; sessionId?: string; images?: number[] };
    result: {
      success: boolean;
      pdfPath?: string;
      engine?: string;
      pages?: number;
      images?: Array<{ page: number; pngBase64: string }>;
      error?: string;
    };
  };
  /**
   * Tables of a CSV / TSV / XLSX / XLS / ODS file through the document plane
   * (one per sheet, rows capped, `totalRows` the real count) for the Canvas.
   */
  readTablePreview: {
    params: { path: string; sessionId?: string };
    result: {
      success: boolean;
      tables?: Array<{
        name: string;
        columns: string[];
        rows: Array<Array<string | number | boolean | null>>;
        totalRows: number;
      }>;
      error?: string;
    };
  };
  /**
   * What the agent changed in a file in this chat: a unified diff between the
   * state before the newest checkpoint run that touched it and the file now
   * (text as is, Office / PDF as the document plane's text). `created`: the
   * run made the file, there is no earlier version.
   */
  fileChangePreview: {
    params: { path: string; sessionId?: string };
    result: {
      success: boolean;
      label?: string;
      changedAt?: number;
      created?: boolean;
      compared?: "text" | "document";
      diff?: string;
      additions?: number;
      deletions?: number;
      truncated?: boolean;
      error?: string;
    };
  };
  /**
   * Transcript of a recording for the Canvas's media view, from the document
   * cache only — never starts a transcription (`available: false` then).
   */
  readMediaTranscript: {
    params: { path: string; sessionId?: string };
    result: {
      success: boolean;
      available?: boolean;
      folderTranscriptionOn?: boolean;
      locale?: string;
      lines?: Array<{ seconds: number; text: string }>;
      error?: string;
    };
  };
  /** Settings › Active tools: the chat builtins the user may switch off, by catalog group. */
  listChatToolCatalog: {
    params: undefined;
    result: import("../../tools/chat-tool-settings-catalog.js").ChatToolSettingsCatalog;
  };
  /** Optional Office rendering pack (LibreOffice): status, sizes, install progress. */
  getOfficeRenderingPack: {
    params: undefined;
    result: import("../office-pack-route.js").OfficePackRouteStatus;
  };
  /** Start the pack download + install in the background; poll getOfficeRenderingPack for progress. */
  installOfficeRenderingPack: {
    params: undefined;
    result: import("../office-pack-route.js").OfficePackRouteStatus;
  };
  removeOfficeRenderingPack: {
    params: undefined;
    result: import("../office-pack-route.js").OfficePackRouteStatus;
  };
  /**
   * Quick-open fuzzy file search (gitignore-aware). One ranking for every
   * client; `positions` index matched characters for highlighting.
   */
  searchWorkspaceFiles: {
    params: { query: string; limit?: number; root?: WorkspaceFileRoot };
    result: {
      success: boolean;
      results?: Array<{ path: string; score: number; positions: number[] }>;
      candidateCount?: number;
      truncated?: boolean;
      error?: string;
    };
  };
  /**
   * The lines of the folder's text files that hold `query` as typed, grouped by
   * file; `ranges` index the matched characters of `text` as `[start, end)`.
   */
  searchWorkspaceText: {
    params: { query: string; limit?: number; root?: WorkspaceFileRoot };
    result: { success: true } & TextMatches;
  };
  /**
   * Explorer file operations on the user's behalf. Like `writeWorkspaceFile`,
   * each is sandbox-checked and recorded in the checkpoint plane first, so it
   * is undoable (`revertCheckpointFile` with the returned `runId` + `path`).
   * Outside the folder the chat works in `path` is relative to that root, so
   * the undo path is `undoPath` instead; a read-only working folder refuses
   * every operation.
   */
  workspaceFileOperation: {
    params: {
      op: "createFile" | "createFolder" | "rename" | "duplicate" | "delete";
      path: string;
      newPath?: string;
      content?: string;
      root?: WorkspaceFileRoot;
    };
    result: {
      success: boolean;
      error?: string;
      path?: string;
      runId?: string;
      /** The `revertCheckpointFile` path of the result, when it is not `path`. */
      undoPath?: string;
    };
  };
  /**
   * The chat's working folder: absolute `root`, what the chat may do there
   * (`access`) and the files THIS conversation changed in it (`changes`,
   * folder-relative POSIX paths, derived from its checkpoint runs). A change
   * is undone with `revertCheckpointFile({ runId, path: undoPath })`. No
   * working folder: `{ success: true }` without `root`. Local clients only.
   */
  workingFolderStatus: {
    params: Record<string, never>;
    result: import("../working-folder-status.js").WorkingFolderStatusResult;
  };
  discardWorkspaceGitFile: {
    params: { path?: string; isUntracked?: boolean; sessionId?: string };
    result: unknown;
  };
  discardWorkspaceGitHunk: {
    params: { path?: string; patchBody?: string; sessionId?: string };
    result: unknown;
  };
  /**
   * Write a workspace file on the user's behalf (built-in editor "Save").
   *
   * Goes through the runtime rather than straight from Swift so a manual edit
   * is sandbox-checked and recorded as the user's own change
   * (`checkpointManager.userChange`): undoable, and left alone by a rewind of
   * the agent's runs. `expectedModifiedAtMs` is the editor's load-time baseline — the
   * runtime refuses the write when the file changed since then (unless `force`).
   */
  writeWorkspaceFile: {
    params: {
      path?: string;
      content?: string;
      expectedModifiedAtMs?: number;
      /** The file text the editor last read; a different text on disk is a conflict even within the mtime tolerance. */
      expectedContent?: string;
      force?: boolean;
      root?: WorkspaceFileRoot;
    };
    result: {
      success: boolean;
      error?: string;
      conflict?: boolean;
      modifiedAtMs?: number;
    };
  };
}
