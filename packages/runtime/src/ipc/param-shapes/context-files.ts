import type { IpcContextFileMethods } from "../protocol/context-files.js";
import type { ParamShapes } from "./types.js";

export const CONTEXT_FILES_PARAM_SHAPES: ParamShapes<IpcContextFileMethods> = {
  setChatProjectFileInContext: { id: "id", ref: "string", inContext: "boolean" }
};
