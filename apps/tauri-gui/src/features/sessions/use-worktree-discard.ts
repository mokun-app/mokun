/**
 * The sidebar row's "Discard worktree" flow: confirm, then (only when the
 * runtime says work would be lost) one confirm per loss it names, each
 * resending the request with that loss's own flag. Presentation state only — the runtime removes the
 * folder, stops its dev servers and unbinds the chat.
 */

import { useCallback, useRef, useState } from "react";
import type { SessionSummary } from "../../application/session-store.js";
import {
  acceptRisk,
  NO_ACCEPTED_RISKS,
  refusedOutcome,
  type AcceptedRisks,
  type DiscardOptions,
  type DiscardOutcome,
  type DiscardRisk
} from "../../domain/session-worktree.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";

export type DiscardPrompt = { kind: "confirm" } | { kind: "force"; risk: DiscardRisk };

export type DiscardSend = (sessionId: string, options: DiscardOptions) => Promise<DiscardOutcome>;

export interface DiscardFlowState {
  candidate: SessionSummary | null;
  prompt: DiscardPrompt | null;
  deleteBranch: boolean;
  /** Losses the user confirmed in this flow; sent with every later request. */
  accepted: AcceptedRisks;
  busy: boolean;
  /** The last request's final word when it needs one; shown until dismissed. */
  notice: string | null;
}

export const IDLE_DISCARD_FLOW: DiscardFlowState = {
  candidate: null,
  prompt: null,
  deleteBranch: false,
  accepted: NO_ACCEPTED_RISKS,
  busy: false,
  notice: null
};

/** The words for a request that ended without a second confirm; null = nothing to say. */
export function discardNotice(outcome: DiscardOutcome): string | null {
  if (outcome.kind === "discarded") {
    return outcome.branchDeleteError === null
      ? null
      : uiText("sessions.worktree.branchStayed", {
          branch: outcome.branch,
          error: outcome.branchDeleteError
        });
  }
  if (outcome.kind === "refused") {
    return outcome.code === "session_running"
      ? uiText("sessions.worktree.runningFirst")
      : uiText("sessions.worktree.failed", { detail: outcome.message || outcome.code });
  }
  return null;
}

/** State after a request settled: a risk asks again, anything else closes the prompt. */
export function settleDiscard(state: DiscardFlowState, outcome: DiscardOutcome): DiscardFlowState {
  if (outcome.kind === "needsForce") {
    return { ...state, busy: false, prompt: { kind: "force", risk: outcome.risk } };
  }
  const notice = discardNotice(outcome);
  return {
    ...state,
    accepted: NO_ACCEPTED_RISKS,
    busy: false,
    prompt: null,
    notice,
    candidate: outcome.kind === "discarded" ? null : state.candidate
  };
}

export interface WorktreeDiscardFlow extends DiscardFlowState {
  begin: (session: SessionSummary) => void;
  setDeleteBranch: (value: boolean) => void;
  cancel: () => void;
  /** Sends the request the open prompt asks for (the confirmed risk's flag on a risk prompt). */
  submit: () => Promise<void>;
  dismissNotice: () => void;
}

export function useWorktreeDiscard(send: DiscardSend | undefined): WorktreeDiscardFlow {
  const [state, setState] = useState<DiscardFlowState>(IDLE_DISCARD_FLOW);
  const latest = useRef(state);
  latest.current = state;

  const begin = useCallback((session: SessionSummary): void => {
    if (latest.current.busy) return;
    setState({ ...IDLE_DISCARD_FLOW, candidate: session, prompt: { kind: "confirm" } });
  }, []);
  const setDeleteBranch = useCallback(
    (deleteBranch: boolean): void => setState((prev) => ({ ...prev, deleteBranch })),
    []
  );
  const cancel = useCallback((): void => {
    if (!latest.current.busy) setState(IDLE_DISCARD_FLOW);
  }, []);
  const dismissNotice = useCallback(
    (): void => setState((prev) => ({ ...prev, notice: null })),
    []
  );

  const submit = useCallback(async (): Promise<void> => {
    const { candidate, prompt, deleteBranch, busy, accepted: before } = latest.current;
    if (!send || !candidate || !prompt || busy) return;
    const accepted = prompt.kind === "force" ? acceptRisk(before, prompt.risk) : before;
    setState((prev) => ({ ...prev, accepted, busy: true }));
    let outcome: DiscardOutcome;
    try {
      outcome = await send(candidate.id, { deleteBranch, ...accepted });
    } catch (error) {
      outcome = refusedOutcome(unknownErrorMessage(error));
    }
    setState((prev) => settleDiscard(prev, outcome));
  }, [send]);

  return { ...state, begin, setDeleteBranch, cancel, submit, dismissNotice };
}
