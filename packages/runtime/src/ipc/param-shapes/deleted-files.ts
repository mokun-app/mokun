import type { IpcDeletedFileMethods } from "../protocol/deleted-files.js";
import type { ParamShapes } from "./types.js";

export const DELETED_FILES_PARAM_SHAPES: ParamShapes<IpcDeletedFileMethods> = {
  listDeletedProjectFiles: { "projectId?": "string" },
  restoreDeletedProjectFile: { "projectId?": "string", id: "id" },
  purgeDeletedProjectFile: { "projectId?": "string", id: "id" }
};
