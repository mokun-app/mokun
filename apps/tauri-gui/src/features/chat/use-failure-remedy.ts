/** The fix a failure notice offers (Providers, or the composer's model picker) and the Continue beside it. */

import { useState } from "react";
import type { ProviderRemedy } from "../../domain/failure-notice.js";
import type { ComposerProps } from "./composer-types.js";
import type { MessageActionHandlers } from "./MessageRows.js";
import { useStableActions } from "./stable-actions.js";

export function useFailureRemedy(
  onOpenProviders: (() => void) | undefined,
  actions: MessageActionHandlers | undefined,
  composerExtras: Partial<ComposerProps> | undefined,
  onContinue: false | undefined | (() => Promise<void>)
) {
  const [modelPickerRequest, setModelPickerRequest] = useState(0);
  const onFailureRemedy = (remedy: ProviderRemedy): void => {
    if (remedy === "pick_model") setModelPickerRequest((n) => n + 1);
    else onOpenProviders?.();
  };
  return {
    actions: useStableActions(
      actions ? { ...actions, onFailureRemedy, ...(onContinue ? { onContinue } : {}) } : undefined
    ),
    composerProps: { ...composerExtras, modelPickerRequest }
  };
}
