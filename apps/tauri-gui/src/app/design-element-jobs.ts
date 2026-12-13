/**
 * Mokun at work on an element: what the Design preview keeps of a one-sentence change from the moment it
 * is sent until the user moves on. A job names the element(s) by the selectors the client sent (the runtime
 * stores none), so the tag follows the element through every reload of the page. Pure; the state lives in
 * `use-design-element-jobs.ts` and the request in `design-quick-edit.ts`.
 *
 * - `working`: the request is open (Cancel aborts it) — the element carries "Mokun is changing …".
 * - `turn`: the runtime handed the sentence on as an ordinary chat turn; the tag stays while it generates
 *   (Cancel is the chat's own stop).
 * - `changed`: the runtime wrote the page as `runId` — "View before" and "Undo" until the next click.
 */

import { plainElementName } from "../domain/design-element-name.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";
import { quickEditSelection } from "./design-select-requests.js";
import type { ElementJobs } from "./use-design-element-jobs.js";
import type { DesignPicked } from "./use-design-select.js";

export type ElementJobPhase = "working" | "turn" | "changed";

export interface ElementJob {
  id: number;
  /** The page it belongs to (`<session>/<ref>`): another page shows none of it. */
  pageKey: string;
  /** The selectors the request named, the primary element's first. */
  selectors: readonly string[];
  /** What the tag calls the element(s). */
  name: string;
  phase: ElementJobPhase;
  /** `changed` only: the run that wrote the change (`version=<runId>` shows the page before it). */
  runId?: string;
}

/** The selectors of a pick: the primary first, then every other element of a collection. */
export function pickSelectors(chosen: DesignPicked): string[] {
  const others = chosen.elements.flatMap((element) =>
    isRecord(element) && typeof element.selector === "string" ? [element.selector] : []
  );
  return [...new Set([chosen.target.anchor.selector, ...others])];
}

/** What the tag calls a pick: the element by its plain name, a collection by its count. */
export function pickName(chosen: DesignPicked): string {
  return chosen.elements.length > 1
    ? uiText("design.select.collected", { count: chosen.elements.length })
    : plainElementName(chosen.target.anchor.label);
}

/** A change of this element is being made: its selection bar waits (the tag stands where the bar sat). */
export function elementIsBusy(jobs: readonly ElementJob[], selector: string | null): boolean {
  return (
    selector !== null &&
    jobs.some((job) => job.phase !== "changed" && job.selectors.includes(selector))
  );
}

/** The element the page keeps outlined when nothing is picked: the newest job's, so its tag has a box to stand on. */
export function outlinedSelector(jobs: readonly ElementJob[]): string | null {
  return jobs.at(-1)?.selectors[0] ?? null;
}

/**
 * Where the tags go: the newest job of the outlined element stands on that element's box (`boxed`: the
 * page agent has reported one); every other job is listed together, named by its tag.
 */
export function placeTags(
  jobs: readonly ElementJob[],
  outlined: string | null,
  boxed: boolean
): { anchored: ElementJob | null; docked: ElementJob[] } {
  const anchored =
    boxed && outlined !== null
      ? (jobs.findLast((job) => job.selectors[0] === outlined) ?? null)
      : null;
  return { anchored, docked: jobs.filter((job) => job !== anchored) };
}

/**
 * Sends the sentence for the picked element(s) as a job, and settles it by what the runtime answers. The
 * pick stays as it is while the request is open (its bar waits, see `elementIsBusy`): a cancel or a
 * refusal leaves it for the user to try again. Resolves to a failure reason, null otherwise.
 */
export async function runQuickEditJob(
  input: Omit<Parameters<typeof quickEditSelection>[0], "signal"> & {
    pageKey: string;
    jobs: ElementJobs;
    /** The answer took the change out of the page's hands: the pick ends (unless the user picked on already). */
    release: () => void;
    /** The runtime sent the sentence on as a chat turn. */
    onSentToChat: () => void;
    /** The runtime wrote the page without naming the run: nothing to undo or view from the tag. */
    onApplied: () => void;
  }
): Promise<string | null> {
  const { jobs } = input;
  const { id, signal } = jobs.begin({
    pageKey: input.pageKey,
    selectors: pickSelectors(input.chosen),
    name: pickName(input.chosen)
  });
  let done: Awaited<ReturnType<typeof quickEditSelection>>;
  try {
    done = await quickEditSelection({ ...input, signal });
  } catch (cause) {
    jobs.end(id);
    throw cause;
  }
  if (done === null || done.failure !== undefined || done.result === "cancelled") {
    jobs.end(id);
    return done?.failure ?? null;
  }
  input.release();
  if (done.result === "sent") {
    jobs.settle(id, { phase: "turn" });
    input.onSentToChat();
  } else if (done.result === "applied" && done.runId !== undefined) {
    jobs.settle(id, { phase: "changed", runId: done.runId });
  } else {
    jobs.end(id);
    input.onApplied();
  }
  return null;
}
