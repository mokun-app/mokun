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
  draftGitCommitMessage: { paths: "array" },
  commitGitFiles: { paths: "array", message: "string" },
  runGitStripAction: { action: "string" },
  startSideTask: { messageId: "string" },
  dismissSideTask: { messageId: "string" },
  updateEmailDraft: { messageId: "string", draft: "object" },
  resolvePlaces: { messageId: "string" },
  listWorkspaceFiles: {
    "path?": "string",
    "depth?": "int",
    "includeHidden?": "boolean",
    "root?": ["workspace", "working-folder"]
  },
  readWorkspaceFile: {
    path: "id",
    "maxBytes?": "int",
    "encoding?": ["utf8", "base64"],
    "root?": ["workspace", "working-folder"]
  },
  renderDocumentPreview: { path: "id", "sessionId?": "string", "images?": "array" },
  readTablePreview: { path: "id", "sessionId?": "string" },
  fileChangePreview: { path: "id", "sessionId?": "string" },
  readMediaTranscript: { path: "id", "sessionId?": "string" },
  listChatToolCatalog: null,
  getOfficeRenderingPack: null,
  installOfficeRenderingPack: null,
  removeOfficeRenderingPack: null,
  searchWorkspaceFiles: {
    query: "string",
    "limit?": "int",
    "root?": ["workspace", "working-folder"]
  },
  searchWorkspaceText: {
    query: "string",
    "limit?": "int",
    "root?": ["workspace", "working-folder"]
  },
  workspaceFileOperation: {
    op: "string",
    path: "id",
    "newPath?": "string",
    "content?": "string",
    "root?": ["workspace", "working-folder"]
  },
  workingFolderStatus: null,
  discardWorkspaceGitFile: { "path?": "string", "isUntracked?": "boolean", "sessionId?": "string" },
  discardWorkspaceGitHunk: { "path?": "string", "patchBody?": "string", "sessionId?": "string" },
  writeWorkspaceFile: {
    "path?": "string",
    "content?": "string",
    "expectedModifiedAtMs?": "number",
    "expectedContent?": "string",
    "force?": "boolean"
  }
};
