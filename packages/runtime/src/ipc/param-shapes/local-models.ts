import type { IpcLocalModelMethods } from "../protocol/local-models.js";
import type { ParamShapes } from "./types.js";

export const LOCAL_MODEL_PARAM_SHAPES: ParamShapes<IpcLocalModelMethods> = {
  getLocalLibrary: null,
  suggestLocalModel: null,
  searchLocalModels: { words: "string" },
  getModelMakers: { ids: "array" },
  getLocalModelVersions: { repo: "string", "measure?": "boolean" },
  downloadLocalModel: { repo: "string", version: "string" },
  resumeLocalDownload: { id: "string" },
  pauseLocalDownload: { id: "string" },
  cancelLocalDownload: { id: "string" },
  removeLocalModel: { id: "string" },
  getLocalModelSetup: { id: "string", "choices?": "object", "downloadBytes?": "number" },
  customizeLocalModel: { id: "string", choices: "object" },
  useLocalModelFolder: { path: "id", use: ["downloads", "search", "none"] },
  getLocalEngineLog: null,
  clearLocalEngineSaved: null,
  signInToHub: null,
  cancelHubSignIn: null,
  signOutOfHub: null,
  unloadLocalModel: null
};
