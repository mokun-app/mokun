import { configureTokenCalibrationStore } from "./models/token-calibration.js";
import { configureWireSupportEvidenceStore } from "./provider/wire-support-evidence.js";
import { configureGitControlStore } from "./tools/host-git.js";
import { persistSharedLatencyModel } from "./utils/learned-deadline.js";

/** Point every store that must outlive a restart at Mokun's per-user config dir. */
export function configureConfigDirStores(configDir: string): void {
  configureTokenCalibrationStore(configDir);
  configureGitControlStore(configDir);
  configureWireSupportEvidenceStore(configDir);
  persistSharedLatencyModel(configDir);
}
