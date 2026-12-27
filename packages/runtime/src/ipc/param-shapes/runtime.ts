import type { IpcRuntimeMethods } from "../protocol/runtime.js";
import type { ParamShapes } from "./types.js";

export const RUNTIME_PARAM_SHAPES: ParamShapes<IpcRuntimeMethods> = {
  releaseRuntime: {}
};
