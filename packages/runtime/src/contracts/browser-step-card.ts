import type { DisplayPhrase, PresentationPhase } from "./presentation-types.js";

/** Where "show in the pane" goes: select the tab `tabId`, else the open tab on `url` (origin and path), else only reveal the pane. */
export interface BrowserStepCardTarget {
  url: string;
  tabId?: string;
}

export interface BrowserStepCardStep {
  stepId: string;
  label: string;
  labelPhrase: DisplayPhrase;
  phase: PresentationPhase;
}

/** What one finished `browser` call says about the page, kept on its rail step. */
export interface BrowserStepFacts {
  /** What the call did, as a catalog phrase (`browserActionPhrase`). */
  label?: DisplayPhrase;
  /** The page the call ended on, token values redacted. */
  url?: string;
  /** The tab the call opened or switched to; absent when the call did neither. */
  tabId?: string;
  /** The browser the call runs in, from its arguments; absent while those are still written. */
  engine?: BrowserPaneEngineKind;
  /** The user's own browser by name ("Microsoft Edge"), when the answer said it. */
  browserName?: string;
  /** Newest picture of the call (a screenshot): a path like `StepDetail.images`. */
  image?: string;
  /** Later step of a folded stretch: the id of the step that carries the card. */
  foldedInto?: string;
  /** First step of a stretch: the card the whole stretch is drawn as. */
  card?: BrowserStepCard;
}

export interface BrowserStepCard {
  /** Every step of the stretch, the carrier first. */
  stepIds: string[];
  /** Running while any step runs, else the phase of the last step. */
  phase: PresentationPhase;
  count: number;
  /** `host[:port]` of the last page the stretch ended on. */
  host?: string;
  /** "Browser · localhost:5173 · 4 steps", base language; `titlePhrase` renders it per language. */
  title: string;
  titlePhrase: DisplayPhrase[];
  steps: BrowserStepCardStep[];
  show?: BrowserStepCardTarget;
  /** The user's own browser the steps ran in ("Microsoft Edge", else "Your browser"); absent for the pane. */
  ownBrowser?: string;
  ownBrowserPhrase?: DisplayPhrase;
  /** Picture of the newest step that has one. */
  image?: string;
}

export type BrowserPaneEngineKind = "pane" | "chrome";
