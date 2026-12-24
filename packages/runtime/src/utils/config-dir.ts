/**
 * Mokun's own config dir for host-level state (Office rendering pack, OCR soak
 * log, media transcription opt-ins, the browser pane's ad-block engine) —
 * never the folder being read.
 */

import { getGlobalConfigDirFromEnv } from "@mokun/core";

export function mokunConfigDir(): string {
  return getGlobalConfigDirFromEnv();
}
