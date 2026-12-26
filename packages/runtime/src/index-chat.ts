// ---------------------------------------------------------------------------
// Chat projects: layout, files, library, deliverable paths
// ---------------------------------------------------------------------------
export {
  CHATS_DIR,
  CHAT_LIBRARY_DIR,
  CHAT_PROJECT_MANIFEST,
  CHAT_ARTIFACTS_DIR,
  CHAT_SESSION_AREAS,
  artifactsRootOf,
  chatDeliverableScope,
  chatProjectDocumentsRoot,
  chatProjectLibraryRoot,
  chatSessionRoot,
  ensureChatSessionRoot,
  type ChatDeliverableScope
} from "./workspace/chat-session-layout.js";
export {
  listChatFiles,
  listProjectArtifacts,
  resolveChatFileRef,
  type ChatFileArea,
  type ChatFileEntry,
  type ChatFileRef,
  type ChatFilesListing,
  type ProjectArtifactEntry,
  type ProjectArtifactsListing
} from "./chat/chat-files.js";
export {
  companionListRow,
  projectRowFields,
  type SessionProjectClass
} from "./chat/session-list-rows.js";
export { removeChatLibraryEntry } from "./chat/library-remove.js";
export { addProjectContextFile } from "./chat/project-context-files.js";
export {
  MAX_PROJECT_DOCUMENTS,
  MAX_PROJECT_DOCUMENT_BYTES,
  libraryFileSegments,
  resolveLibraryDocument,
  setFileInContext,
  type ProjectDocumentRow
} from "./chat/project-documents.js";
export { keepChatArtifact, type KeepResult } from "./chat/chat-keep.js";
export { dropKeptMoves, listKeptFiles, readKeptMoves } from "./workspace/chat-kept.js";
export {
  isChatReservedWritePath,
  mapPathToWorkingFolder,
  resolveChatDeliverableWritePath,
  shouldRedirectChatDeliverablePath,
  suggestChatArtifactPath,
  type ChatDeliverablePathPolicyOptions,
  type ChatDeliverablePathRedirect
} from "./workspace/chat-deliverable-path-policy.js";
