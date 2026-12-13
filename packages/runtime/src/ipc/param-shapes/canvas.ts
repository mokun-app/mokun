import type { IpcCanvasMethods } from "../protocol/canvas.js";
import type { ParamShapes } from "./types.js";

export const CANVAS_PARAM_SHAPES: ParamShapes<IpcCanvasMethods> = {
  loadWhiteboard: { "path?": "string", "sessionId?": "string", "ifRevisionNot?": "string" },
  renderWhiteboardEditor: { "path?": "string", "sessionId?": "string" },
  saveWhiteboard: {
    "path?": "string",
    "spec?": "any",
    "sessionId?": "string",
    "baseRevision?": "string"
  },
  exportWhiteboard: {
    "path?": "string",
    "sessionId?": "string",
    "name?": "string",
    "data?": "string",
    "encoding?": "string",
    "format?": "any",
    "spec?": "any"
  }
};
