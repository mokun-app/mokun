export {
  COMPANION_TOKEN_FILE,
  getCompanionTokenPath,
  getGlobalConfigDir,
  getGlobalConfigDirFromEnv,
  getRuntimeRunDir,
  getSecretBlobDir,
  isEscapingRelative,
  isPathInside,
  isPathInsideOrSame,
  SECRET_BLOB_DIR,
  stripWindowsVerbatimPrefix,
  type GlobalConfigDirInput,
  type SupportedPlatform
} from "./platform/path-utils.js";
export { isOnUnmountedVolume, type VolumeProbe } from "./platform/mount-points.js";
export {
  DEFAULT_MAX_CONTEXT_TOKENS,
  DEFAULT_REQUEST_TIMEOUT_MS
} from "./config/context-defaults.js";
