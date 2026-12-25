import path from "node:path";

import { getSecretBlobDir } from "@mokun/core";

import { configureHuggingFaceModelStore } from "./models/huggingface-model-store.js";
import { configureModelsDevStore } from "./models/models-dev-store.js";
import { configureTokenCalibrationStore } from "./models/token-calibration.js";
import { configureWireSupportEvidenceStore } from "./provider/wire-support-evidence.js";
import { configureGitControlStore } from "./workspace/host-git.js";
import { persistSharedLatencyModel } from "./utils/learned-deadline.js";
import { clearEmptyFilesAt } from "./utils/misplaced-file.js";

/** Point every store that must outlive a restart at Mokun's per-user config dir. */
export function configureConfigDirStores(configDir: string): void {
  clearEmptyFilesAt([getSecretBlobDir(configDir)]);
  configureTokenCalibrationStore(configDir);
  configureModelsDevStore(path.join(configDir, "models-dev"));
  configureHuggingFaceModelStore(configDir);
  configureGitControlStore(configDir);
  configureWireSupportEvidenceStore(configDir);
  persistSharedLatencyModel(configDir);
}
