import { WORKSPACE_FILE_ROOTS } from "../explorer-root.js";
import type { IpcInspectorMethods } from "../protocol/inspector.js";
import type { ParamShapes } from "./types.js";

export const INSPECTOR_PARAM_SHAPES: ParamShapes<IpcInspectorMethods> = {
  startInspectorShellTask: { "cols?": "number", "rows?": "number" },
  readInspectorShellTask: { "taskId?": "string", "offset?": "number", "waitMs?": "number" },
  listInspectorShellTasks: { "origin?": "string" },
  writeInspectorShellTask: { "taskId?": "string", "input?": "string" },
  killInspectorShellTask: { "taskId?": "string" },
  resizeInspectorShellTask: { "taskId?": "string", "cols?": "number", "rows?": "number" },
  loadWorkspaceGitChanges: { "ifRevisionNot?": "string", "sessionId?": "string" },
  loadGitCommitFiles: {},
  loadGitCommitHunks: { path: "string" },
  draftGitCommitMessage: { paths: "array", "parts?": "array" },
  commitGitFiles: { paths: "array", message: "string", "parts?": "array" },
  loadGitHistory: { "query?": "string", "skip?": "int" },
  loadGitHistoryCommit: { id: "id" },
  revertGitCommit: { id: "id" },
  runGitStripAction: { action: "string" },
  setPullRequestCare: { "options?": "object" },
  startSideTask: { messageId: "string" },
  dismissSideTask: { messageId: "string" },
  updateEmailDraft: { messageId: "string", draft: "object" },
  resolvePlaces: { messageId: "string" },
  listWorkspaceFiles: {
    "path?": "string",
    "depth?": "int",
    "includeHidden?": "boolean",
    "root?": WORKSPACE_FILE_ROOTS
  },
  readWorkspaceFile: {
    path: "id",
    "maxBytes?": "int",
    "encoding?": ["utf8", "base64"],
    "root?": WORKSPACE_FILE_ROOTS
  },
  renderDocumentPreview: { path: "id", "sessionId?": "string", "images?": "array" },
  readTablePreview: { path: "id", "sessionId?": "string" },
  readNotebookPreview: { path: "id", "sessionId?": "string" },
  fileChangePreview: { path: "id", "sessionId?": "string", "runId?": "string" },
  readMediaTranscript: { path: "id", "sessionId?": "string" },
  listChatToolCatalog: null,
  getOfficeRenderingPack: null,
  installOfficeRenderingPack: null,
  removeOfficeRenderingPack: null,
  searchWorkspaceFiles: {
    query: "string",
    "limit?": "int",
    "root?": WORKSPACE_FILE_ROOTS
  },
  searchWorkspaceText: {
    query: "string",
    "limit?": "int",
    "root?": WORKSPACE_FILE_ROOTS
  },
  workspaceFileOperation: {
    op: "string",
    path: "id",
    "newPath?": "string",
    "content?": "string",
    "root?": WORKSPACE_FILE_ROOTS
  },
  workingFolderStatus: null,
  discardWorkspaceGitFile: { "path?": "string", "isUntracked?": "boolean", "sessionId?": "string" },
  discardWorkspaceGitHunk: { "path?": "string", "patchBody?": "string", "sessionId?": "string" },
  writeWorkspaceFile: {
    "path?": "string",
    "content?": "string",
    "expectedModifiedAtMs?": "number",
    "expectedContent?": "string",
    "force?": "boolean",
    "root?": WORKSPACE_FILE_ROOTS
  }
};
