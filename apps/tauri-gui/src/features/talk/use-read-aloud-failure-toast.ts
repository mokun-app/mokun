/** A read-aloud that did not play says so in a toast, wherever it was started (a message, the settings sample). Swift: `ChatView` on `readAloudFailure`. */

import { useEffect } from "react";
import { readAloudFailureText } from "../../application/speech/speech-copy.js";
import { showToast } from "../../application/toast-store.js";
import {
  dismissReadAloudFailure,
  getReadAloudFailure,
  subscribeSpeakingMessageId
} from "../chat/read-aloud.js";

export function useReadAloudFailureToast(): void {
  useEffect(
    () =>
      subscribeSpeakingMessageId(() => {
        const failure = getReadAloudFailure();
        if (failure === null) return;
        showToast(readAloudFailureText(failure), { isError: true });
        dismissReadAloudFailure();
      }),
    []
  );
}
