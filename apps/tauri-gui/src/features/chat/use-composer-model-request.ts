/**
 * What the composer does when there is no model to send with, or when a refused send names its fix:
 * open the model picker, or Providers when no model exists to pick.
 */

import { useState } from "react";
import type { ProviderRemedy } from "../../domain/failure-notice.js";
import { modelIsMissing } from "./composer-send-state.js";
import type { ComposerProps } from "./composer-types.js";

export function useComposerModelRequest(props: ComposerProps, ready: boolean) {
  const [request, setRequest] = useState(0);
  const missing = modelIsMissing({
    ready,
    canChoose: Boolean(props.onSelectModel || props.onOpenProviders),
    activeModel: props.activeModel
  });
  const hasModels = (props.modelOptions?.length ?? 0) + (props.availableModels?.length ?? 0) > 0;
  const openPicker = (): void => setRequest((n) => n + 1);
  const chooseModel = (): void => {
    if (hasModels || !props.onOpenProviders) openPicker();
    else props.onOpenProviders();
  };
  const onRemedy = (remedy: ProviderRemedy): void => {
    if (remedy === "pick_model" && hasModels) openPicker();
    else if (props.onOpenProviders) props.onOpenProviders();
    else openPicker();
  };
  return {
    draft: { onNeedModel: missing ? chooseModel : undefined, onRemedy },
    prompt: { missing, openRequest: request + (props.modelPickerRequest ?? 0) }
  };
}
