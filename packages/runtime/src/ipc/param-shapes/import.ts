import type { IpcImportMethods } from "../protocol/import.js";
import type { ParamShapes } from "./types.js";

export const IMPORT_PARAM_SHAPES: ParamShapes<IpcImportMethods> = {
  previewImport: { "paste?": "object", "paths?": "array", sort: "boolean" },
  commitImport: {
    previewId: "id",
    "profile?": "object",
    "style?": "object",
    memories: "array",
    projectIds: "array",
    chats: ["sidebar", "searchable", "none"],
    "rememberGeneralChats?": "boolean",
    "learn?": "object"
  },
  undoImport: { batchId: "id" },
  getImportStatus: null
};
