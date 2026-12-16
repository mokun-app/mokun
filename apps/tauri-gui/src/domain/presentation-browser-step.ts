/**
 * The `browser` facts of a rail step (runtime `agent/presentation/browser-step-card.ts`):
 * the page a call ended on, and — on the first step of a stretch — the card the
 * whole stretch is drawn as. Later steps of the stretch point at the carrier
 * with `foldedInto`. The wire strings are already in the user's language.
 */

import { isRecord } from "./is-record.js";
import { isPhase, optionalString, type PresentationPhase } from "./presentation-vocabulary.js";

export interface BrowserCardStepView {
  stepId: string;
  label: string;
  phase: PresentationPhase;
}

/** Where "show in the pane" goes (`selectBrowserShowAction`). */
export interface BrowserShowTarget {
  url: string;
  tabId?: string;
}

export interface BrowserStepCardView {
  stepIds: string[];
  phase: PresentationPhase;
  count: number;
  host?: string;
  title: string;
  steps: BrowserCardStepView[];
  show?: BrowserShowTarget;
  /** The user's own browser the steps ran in ("Microsoft Edge"); absent for the browser pane. */
  ownBrowser?: string;
  image?: string;
}

export interface BrowserStepView {
  url?: string;
  tabId?: string;
  image?: string;
  foldedInto?: string;
  card?: BrowserStepCardView;
}

function readCardStep(value: unknown): BrowserCardStepView[] {
  if (!isRecord(value) || typeof value.stepId !== "string" || typeof value.label !== "string") {
    return [];
  }
  return [
    {
      stepId: value.stepId,
      label: value.label,
      phase: isPhase(value.phase) ? value.phase : "completed"
    }
  ];
}

function readShow(value: unknown): BrowserShowTarget | undefined {
  if (!isRecord(value) || typeof value.url !== "string" || !value.url) return undefined;
  const tabId = optionalString(value.tabId);
  return { url: value.url, ...(tabId ? { tabId } : {}) };
}

function readCard(value: unknown): BrowserStepCardView | undefined {
  if (!isRecord(value) || typeof value.title !== "string" || !Array.isArray(value.steps)) {
    return undefined;
  }
  const steps = value.steps.flatMap(readCardStep);
  if (steps.length === 0) return undefined;
  const show = readShow(value.show);
  const host = optionalString(value.host);
  const image = optionalString(value.image);
  const ownBrowser = optionalString(value.ownBrowser);
  return {
    stepIds: Array.isArray(value.stepIds)
      ? value.stepIds.filter((id): id is string => typeof id === "string")
      : steps.map((step) => step.stepId),
    phase: isPhase(value.phase) ? value.phase : "completed",
    count: typeof value.count === "number" ? value.count : steps.length,
    title: value.title,
    steps,
    ...(host ? { host } : {}),
    ...(show ? { show } : {}),
    ...(ownBrowser ? { ownBrowser } : {}),
    ...(image ? { image } : {})
  };
}

/** The `browser` object of a step; undefined when it carries nothing the client draws. */
export function readBrowserStep(value: unknown): BrowserStepView | undefined {
  if (!isRecord(value)) return undefined;
  const view: BrowserStepView = {};
  for (const key of ["url", "tabId", "image", "foldedInto"] as const) {
    const text = optionalString(value[key]);
    if (text) view[key] = text;
  }
  const card = readCard(value.card);
  if (card) view.card = card;
  return Object.keys(view).length > 0 ? view : undefined;
}
