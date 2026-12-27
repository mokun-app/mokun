import { showToast } from "../application/toast-store.js";
import { isRuntimeWorking } from "../domain/runtime-failure.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";

/**
 * Puts the runtime in front to sleep. One that still works refuses: the sentence is shown
 * and the connection stays; after anything else `released` lets the shell go of it.
 */
export async function stopFrontRuntime(connectionId: string, released: () => void): Promise<void> {
  const { stopRuntime } = await import("../infrastructure/tauri/desktop-bridge.js");
  try {
    await stopRuntime(connectionId);
  } catch (error) {
    if (isRuntimeWorking(unknownErrorMessage(error))) {
      showToast(uiText("chatTree.code.sleepFailed"), { isError: true });
      return;
    }
  }
  released();
}
