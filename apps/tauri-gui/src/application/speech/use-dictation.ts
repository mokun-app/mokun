/**
 * The dictation plane for the composer: the controller's state (stage, failure, availability)
 * and its actions, read through React.
 *
 *     const dictation = useDictation();
 *     dictation.state.stage      // idle | starting | recording | transcribing
 *     dictation.toggle(insert)   // record, or stop and transcribe; `insert` gets the text
 *     dictation.cancel()         // drop what was recorded
 */

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { dictationController } from "./speech-defaults.js";
import type { DictationController } from "./dictation-controller.js";
import type { DictationState } from "./dictation-types.js";

export interface DictationApi {
  state: DictationState;
  refreshAvailability(): Promise<void>;
  toggle(deliver: (text: string) => void): Promise<void>;
  cancel(): void;
  dismissFailure(): void;
}

export function useDictationController(controller: DictationController): DictationApi {
  const state = useSyncExternalStore(
    useCallback((onChange: () => void) => controller.subscribe(onChange), [controller]),
    () => controller.getState(),
    () => controller.getState()
  );
  return useMemo(
    () => ({
      state,
      refreshAvailability: () => controller.refreshAvailability(),
      toggle: (deliver) => controller.toggle(deliver),
      cancel: () => controller.cancel(),
      dismissFailure: () => controller.dismissFailure()
    }),
    [controller, state]
  );
}

export function useDictation(): DictationApi {
  return useDictationController(dictationController());
}
