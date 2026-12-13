/**
 * The take-over sheet's state for a copied page (`previewTakeOver`, then
 * `takeOver`, both in the page's chat): opening it reads the preview, a button
 * answers it. The runtime refuses in its own words (`stale`, `source_gone`,
 * `page_busy` …) and the sheet shows them. A landed answer closes the sheet:
 * the runtime announces the changed files, which reloads the page and the
 * listings that carry the chip. "Keep both" opens the variant it wrote.
 */

import { useCallback, useRef, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { readDesignPageStepFailure } from "../domain/design-page-history.js";
import {
  readTakeOverPreview,
  readTakeOverResult,
  type TakeOverPreviewView
} from "../domain/design-take-over.js";
import {
  takeOverParams,
  withPick,
  type TakeOverButtonId,
  type TakeOverPick,
  type TakeOverPicks
} from "../domain/design-take-over-sheet.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";

/** The copied page and how the sheet words its source ("From your chat “Pitch”"). */
export interface TakeOverRequest {
  sessionId: string;
  ref: string;
  from: string;
  /** Shows a page of the same chat (the variant "Keep both" wrote). */
  openPage?: ((ref: string) => void) | undefined;
}

export type TakeOverPhase =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | {
      kind: "ready";
      preview: TakeOverPreviewView;
      picks: TakeOverPicks;
      working: boolean;
      /** The runtime's refusal of the last answer. */
      error: string | null;
    };

export interface TakeOver {
  request: TakeOverRequest | null;
  phase: TakeOverPhase;
  open: (request: TakeOverRequest) => void;
  close: () => void;
  pick: (id: string, pick: TakeOverPick) => void;
  answer: (button: TakeOverButtonId) => void;
}

const LOADING: TakeOverPhase = { kind: "loading" };
const requestFailed = (): string => uiText("app.errors.requestFailed");

export function useTakeOver(chatStore: ChatStore): TakeOver {
  const [request, setRequest] = useState<TakeOverRequest | null>(null);
  const [phase, setPhase] = useState<TakeOverPhase>(LOADING);
  // A newer sheet (or a closed one) makes an answer in flight outdated.
  const current = useRef(0);

  const close = useCallback((): void => {
    current.current += 1;
    setRequest(null);
  }, []);

  const open = useCallback(
    (next: TakeOverRequest): void => {
      const call = ++current.current;
      setRequest(next);
      setPhase(LOADING);
      void chatStore
        .executeRaw("previewTakeOver", { ref: next.ref }, { sessionId: next.sessionId })
        .then((outcome) => {
          if (call !== current.current) return;
          if (outcome.kind !== "ok") return setPhase({ kind: "failed", message: outcome.message });
          const preview = readTakeOverPreview(outcome.result);
          setPhase(
            preview
              ? { kind: "ready", preview, picks: {}, working: false, error: null }
              : {
                  kind: "failed",
                  message: readDesignPageStepFailure(outcome.result)?.text ?? requestFailed()
                }
          );
        })
        .catch((cause: unknown) => {
          if (call === current.current) {
            setPhase({ kind: "failed", message: unknownErrorMessage(cause) });
          }
        });
    },
    [chatStore]
  );

  const pick = useCallback((id: string, side: TakeOverPick): void => {
    setPhase((prev) =>
      prev.kind === "ready" ? { ...prev, picks: withPick(prev.picks, id, side) } : prev
    );
  }, []);

  const answer = useCallback(
    (button: TakeOverButtonId): void => {
      if (!request || phase.kind !== "ready" || phase.working) return;
      const params = takeOverParams(button, phase.preview, phase.picks, request.ref);
      if (!params) return close();
      const call = current.current;
      const settle = (error: string | null): void => {
        if (call === current.current) setPhase({ ...phase, working: false, error });
      };
      setPhase({ ...phase, working: true, error: null });
      void chatStore
        .executeRaw("takeOver", params, { sessionId: request.sessionId })
        .then((outcome) => {
          if (outcome.kind !== "ok") return settle(outcome.message);
          const result = readTakeOverResult(outcome.result);
          if (!result) {
            return settle(readDesignPageStepFailure(outcome.result)?.text ?? requestFailed());
          }
          if (call !== current.current) return;
          close();
          if (result.variantRef) request.openPage?.(result.variantRef);
        })
        .catch((cause: unknown) => settle(unknownErrorMessage(cause)));
    },
    [chatStore, request, phase, close]
  );

  return { request, phase, open, close, pick, answer };
}
