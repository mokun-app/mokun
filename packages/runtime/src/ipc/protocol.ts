import { assertIpcMethodParams, normalizeIpcParams } from "./parameter-validation.js";

export { assertIpcMethodParams, normalizeIpcParams };
export type { IpcRequest, IpcResponse } from "./browser.js";
export type {
  ArtifactCommentsResult,
  AttachParams,
  AttachResult,
  OsSandboxStatus
} from "./protocol/wire-types.js";
export type { IpcActionResult, IpcMethod, IpcMethodMap } from "./protocol/method-map.js";
export * from "./protocol/method-sets.js";
