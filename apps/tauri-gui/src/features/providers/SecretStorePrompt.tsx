/**
 * The one-time question on a machine without a system keyring: may Mokun seal the user's keys
 * under a key kept on this computer, or keep them in memory until it quits. Open while the
 * runtime reports no answer (`secretStoreNeedsAnswer`) and `suppressed` is false (onboarding
 * and the code start screen come first). Escape records nothing: the question closes for this
 * run and returns at the next start, without ever having stored a key unencrypted.
 */

import type { JSX } from "react";
import { useState } from "react";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { secretStoreNeedsAnswer, type SecretStoreActions } from "./secret-store.js";
import { useSecretStoreStatus } from "./use-secret-store-status.js";

export function SecretStorePrompt({
  mode,
  actions,
  suppressed
}: {
  mode: ThemeMode;
  actions: SecretStoreActions;
  /** The runtime is not connected yet, or something else owns the screen. */
  suppressed: boolean;
}): JSX.Element | null {
  const { status, busy, error, choose } = useSecretStoreStatus(actions, !suppressed);
  const [dismissed, setDismissed] = useState(false);
  if (suppressed || dismissed || !status || !secretStoreNeedsAnswer(status)) return null;
  const message = error
    ? `${uiText("secretStore.message")}\n\n${error}`
    : uiText("secretStore.message");
  return (
    <AlertDialog
      mode={mode}
      title={uiText("secretStore.title")}
      message={message}
      onDismiss={() => setDismissed(true)}
      dismissible={!busy}
      actions={[
        {
          label: uiText("secretStore.encrypt"),
          role: "default",
          disabled: busy,
          onSelect: () => void choose(true)
        },
        {
          label: uiText("secretStore.untilQuit"),
          role: "cancel",
          disabled: busy,
          onSelect: () => void choose(false)
        }
      ]}
    />
  );
}
