import type { IpcChatFileMethods } from "../protocol/chat-files.js";
import type { ParamShapes } from "./types.js";

export const CHAT_FILES_PARAM_SHAPES: ParamShapes<IpcChatFileMethods> = {
  listChatFiles: { "sessionId?": "string" },
  listProjectArtifacts: { "projectId?": "string", "scope?": "string" },
  listChatArtifactPreviews: { "sessionId?": "string", "scope?": "string" },
  getDesignPageThumbnail: { "sessionId?": "string", "path?": "string", "device?": "string" },
  getDesignDeckThumbnail: {
    "sessionId?": "string",
    "path?": "string",
    "index?": "number",
    "hash?": "string"
  },
  getDesignBoard: { "sessionId?": "string", "title?": "string" },
  setDesignPageBoardHidden: { "sessionId?": "string", "path?": "string", "hidden?": "boolean" },
  showHiddenDesignPages: { "sessionId?": "string" },
  listArtifactComments: { "sessionId?": "string", "path?": "string", "pinIds?": "array" },
  updateArtifactComments: {
    "sessionId?": "string",
    "path?": "string",
    "baseRevision?": "number",
    "ops?": "array",
    "pinIds?": "array"
  },
  promoteChatArtifact: { "sessionId?": "string", "path?": "string" },
  removeChatLibraryEntry: { "sessionId?": "string", "path?": "string" },
  mergeChatLibraryCopies: { "projectId?": "string" },
  disconnectArtifactCopy: { "sessionId?": "string", "ref?": "string" }
};
