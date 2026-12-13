/**
 * What the select mode sends to the runtime about its picked element(s)
 * (`use-design-select.ts`): the reference chip for the composer and the quick
 * edit. Facts come from the page agent and stay untrusted until the runtime
 * has read them.
 */

import type { ChatStore } from "../application/chat-store.js";
import type { DesignViewState } from "../domain/design-view-state.js";
import type { ActionGuard } from "./design-action-target.js";
import type { DesignMomentClock } from "./design-moment-clock.js";
import { requestQuickEdit, type quickEditIds } from "./design-quick-edit.js";
import type { DesignPicked } from "./use-design-select.js";

/** "Ask in chat": the runtime validates the pick and describes it as a reference. */
export function admitSelection(
  chatStore: ChatStore,
  page: { sessionId: string; ref: string },
  chosen: DesignPicked,
  view: DesignViewState | undefined
) {
  const { anchor } = chosen.target;
  return chatStore.executeRaw(
    "admitDesignElementReference",
    {
      ref: page.ref,
      element: chosen.element,
      elements: chosen.elements,
      selector: anchor.selector,
      label: anchor.label,
      ...(view ? { view } : {})
    },
    { sessionId: page.sessionId }
  );
}

/**
 * "Ask in chat" end to end: the chat that owns the page comes first, the runtime admits the pick and
 * the composer adopts it. `adopted` says the chip is in; otherwise `reason` (null: nothing to do, the
 * page moved on meanwhile).
 */
export async function askAboutSelection(input: {
  chatStore: ChatStore;
  page: { sessionId: string; ref: string };
  chosen: DesignPicked;
  view: DesignViewState | undefined;
  focusChat: ((sessionId: string) => Promise<void>) | undefined;
  guard: ActionGuard;
  adopt: (result: unknown) => { ok: true } | { ok: false; reason: string };
}): Promise<{ adopted: boolean; reason: string | null }> {
  const { guard } = input;
  await input.focusChat?.(input.page.sessionId);
  if (!guard.current()) return { adopted: false, reason: null };
  const outcome = await admitSelection(input.chatStore, input.page, input.chosen, input.view);
  // The chip belongs to the page it was admitted for.
  if (!guard.current()) return { adopted: false, reason: null };
  const adopted =
    outcome.kind === "ok"
      ? input.adopt(outcome.result)
      : { ok: false as const, reason: outcome.message };
  return adopted.ok ? { adopted: true, reason: null } : { adopted: false, reason: adopted.reason };
}

/** The selection with another selector for its primary element. */
export function withSelector<T extends DesignPicked>(picked: T, selector: string): T {
  const { anchor } = picked.target;
  return { ...picked, target: { ...picked.target, anchor: { ...anchor, selector } } };
}

/**
 * What a quick edit came to: a failure reason to show, the run that wrote the page (`applied`; `runId`
 * is absent from an older runtime), the sentence going on as a chat turn (`sent`), or the user's cancel;
 * null: it no longer applies.
 */
export type QuickEditDone =
  | { failure: string }
  | { failure?: undefined; result: "applied"; runId?: string }
  | { failure?: undefined; result: "sent" | "cancelled" }
  | null;

/**
 * "Quick edit": the picked element(s) and the user's sentence. The chat that
 * owns the page is shown first, like every other request; an answer for a page
 * no longer shown is dropped (`guard`), and `signal` cancels the request.
 */
export async function quickEditSelection(input: {
  chatStore: ChatStore;
  page: { sessionId: string; ref: string };
  chosen: DesignPicked;
  sentence: string;
  view: DesignViewState | undefined;
  focusChat: ((sessionId: string) => Promise<void>) | undefined;
  guard: ActionGuard;
  ids: ReturnType<typeof quickEditIds>;
  signal: AbortSignal;
  /** Times an applied quick edit until the preview shows it (`refine_painted`); absent: not timed. */
  moments?: DesignMomentClock | undefined;
}): Promise<QuickEditDone> {
  const { page, guard } = input;
  const message = input.sentence.trim();
  if (!message) return null;
  const request = {
    page: { sessionId: page.sessionId, ref: page.ref },
    elements: input.chosen.elements,
    message,
    view: input.view,
    surface: "design" as const
  };
  await input.focusChat?.(page.sessionId);
  if (!guard.current()) return null;
  if (input.signal.aborted) return { result: "cancelled" };
  const timing = input.moments?.begin("refine_painted", {
    sessionId: page.sessionId,
    scope: `${page.sessionId}/${page.ref}`
  });
  const outcome = await requestQuickEdit(input.chatStore, {
    ...request,
    clientMessageId: input.ids.idFor(request),
    signal: input.signal
  });
  const current = guard.current();
  // Only a write into the page is painted; a request the runtime sent as a turn is the chat's to show.
  if (outcome.kind === "failed" && current) timing?.failed();
  else if (outcome.kind !== "applied" || !current) timing?.drop();
  if (outcome.kind === "cancelled") input.ids.landed(request);
  if (!current) return null;
  if (outcome.kind === "failed") return { failure: outcome.reason };
  if (outcome.kind === "cancelled") return { result: "cancelled" };
  input.ids.landed(request);
  return outcome.kind === "applied"
    ? { result: "applied", ...(outcome.runId ? { runId: outcome.runId } : {}) }
    : { result: "sent" };
}
