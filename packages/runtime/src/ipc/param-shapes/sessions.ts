import type { IpcSessionMethods } from "../protocol/sessions.js";
import type { ParamShapes } from "./types.js";

export const SESSIONS_PARAM_SHAPES: ParamShapes<IpcSessionMethods> = {
  listSessions: {
    "scope?": ["focused", "all"],
    "includeDesigns?": "boolean",
    "includeArchivedProjects?": "boolean"
  },
  searchEverything: {
    "query?": "string",
    "limit?": "int",
    "fresh?": "boolean",
    "scope?": ["all", "workspace", "archived"],
    "kinds?": "array",
    "workspaceFiles?": "boolean"
  },
  createSession: {
    "workspaceRoot?": "string",
    "chatProjectId?": "string",
    "useWorktree?": "boolean",
    "branchName?": "string",
    "background?": "boolean",
    "incognito?": "boolean",
    "projectId?": "string"
  },
  discardSessionWorktree: {
    sessionId: "id",
    "deleteBranch?": "boolean",
    "forceDirty?": "boolean",
    "forceUnmerged?": "boolean"
  },
  startSessionWorktree: { sessionId: "id", "branchName?": "string" },
  loadSessionWorktree: { sessionId: "id" },
  mergeSessionWorktree: { sessionId: "id", "message?": "string" },
  moveSessionToProject: { sessionId: "id", projectId: "id", "copyMemories?": "boolean" },
  switchSession: { id: "string" },
  openChatProject: { projectId: "string", "sessionId?": "string" },
  renameSession: { id: "string", title: "string" },
  deleteSession: { id: "string" },
  setSessionArchived: { id: "id", archived: "boolean" },
  setSessionPinned: { id: "id", pinned: "boolean" },
  createChatProject: {
    name: "string",
    "icon?": "string",
    "color?": "string",
    "summary?": "string",
    "design?": "any",
    "designSystem?": "any",
    "brief?": "string"
  },
  duplicateChatProject: { id: "string" },
  updateChatProject: {
    id: "string",
    "name?": "string",
    "icon?": "any",
    "color?": "any",
    "instructions?": "string",
    "summary?": "string",
    "pinned?": "boolean",
    "archived?": "boolean",
    "memoryLinks?": "array",
    "documents?": "array",
    "readOnlyPaths?": "array",
    "design?": "any",
    "designSystem?": "any"
  },
  getChatProject: { id: "string" },
  markChatProjectViewed: { projectId: "string" },
  reorderChatProjects: { ids: "array" },
  listProjects: { "detail?": "boolean", "includeArchivedProjects?": "boolean" },
  listCodeProjects: null,
  wakeCodeProject: { projectId: "string" },
  revokeOwnDevice: null,
  createDesignFolder: {
    name: "string",
    "icon?": "string",
    "color?": "string",
    "designSystem?": "string"
  },
  updateDesignFolder: {
    id: "string",
    "name?": "string",
    "icon?": "any",
    "color?": "any",
    "pinned?": "boolean",
    "designSystem?": "any"
  },
  deleteDesignFolder: { id: "string" },
  moveDesignToFolder: { id: "string", folderId: "any" },
  handOffDesignToChatProject: { id: "string", targetProjectId: "string" },
  openInDesign: {
    sessionId: "string",
    ref: "string",
    "folderId?": "string",
    "name?": "string",
    "brief?": "string",
    "duplicate?": "boolean"
  },
  openRepoInDesign: {
    "seedPage?": "string",
    "outputType?": "string",
    "name?": "string",
    "folderId?": "string",
    "duplicate?": "boolean"
  },
  attachDesignFolderReadOnlyPath: { id: "string", path: "string", "label?": "string" },
  rebuildChatProjectIndex: null,
  attachChatProjectDocument: { id: "string", path: "string", "filename?": "string" },
  removeChatProjectDocument: { id: "string", storedPath: "string" },
  attachChatProjectReadOnlyPath: { id: "string", path: "string", "label?": "string" },
  removeChatProjectReadOnlyPath: { id: "string", path: "string" },
  setChatProjectWorkingFolder: { id: "string", path: "any" },
  addChatProjectLibraryFile: { id: "string", path: "string", "filename?": "string" },
  deleteProject: { "projectId?": "id", workspaceRoot: "id" },
  peekSession: { id: "string", "authored?": "boolean" },
  loadSession: { id: "string" },
  setChatWorkingFolder: { path: "any" },
  setFolderIndexPaused: { paused: "boolean" },
  getFolderIndexPlan: { path: "string" },
  getFolderTranscriptionPlan: null,
  setFolderTranscription: { enabled: "boolean" },
  patchSessionPins: { "chatMcpServers?": "array" },
  exportSession: { "id?": "string", "format?": "string" },
  forkSession: { messageId: "string", "sessionId?": "string" },
  fetchTurnDetails: { id: "string", turnId: "string", "agentId?": "string" },
  fetchMessageDetails: { id: "string", messageId: "string", "agentId?": "string" },
  fetchSubAgentChat: { id: "string", agentId: "string" },
  stopSubAgent: { id: "string", agentId: "string" },
  fetchOlderMessages: { id: "string", beforeOrder: "number", "limit?": "number" }
};
