/**
 * The page prompt the pane still has to show. An answer hides its prompt at
 * once (the runtime's state lags), but the runtime drops page input while a
 * dialog is open, so an answer that fails must bring the prompt back.
 */

import { useCallback, useState } from "react";
import type { BrowserPagePrompt } from "../../domain/browser-page-prompt.js";
import type { BrowserPanePort } from "./browser-pane-port.js";
import type { BrowserPromptAnswer } from "./BrowserPromptOverlay.js";

export interface BrowserPrompts {
  prompt: BrowserPagePrompt | null;
  answer: (id: string, answer: BrowserPromptAnswer) => void;
  chooseFiles: (id: string, multiple: boolean) => void;
}

export function useBrowserPrompts(
  port: Pick<BrowserPanePort, "answerPrompt" | "chooseUploadFiles">,
  current: BrowserPagePrompt | null | undefined,
  setError: (reason: string | null) => void
): BrowserPrompts {
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const hide = useCallback((id: string): void => {
    setAnswered((previous) => new Set(previous).add(id));
  }, []);
  const show = useCallback((id: string): void => {
    setAnswered((previous) => {
      const next = new Set(previous);
      next.delete(id);
      return next;
    });
  }, []);
  const settle = useCallback(
    (id: string, reply: { ok: true } | { ok: false; reason: string }): void => {
      if (reply.ok) return;
      show(id);
      setError(reply.reason);
    },
    [show, setError]
  );
  return {
    prompt: current && !answered.has(current.id) ? current : null,
    answer: (id, answer) => {
      hide(id);
      setError(null);
      void port.answerPrompt({ id, ...answer }).then(
        (reply) => settle(id, reply),
        (error: unknown) => settle(id, { ok: false, reason: String(error) })
      );
    },
    chooseFiles: (id, multiple) => {
      hide(id);
      void port.chooseUploadFiles(id, multiple).then(
        (reply) => settle(id, reply),
        (error: unknown) => settle(id, { ok: false, reason: String(error) })
      );
    }
  };
}
