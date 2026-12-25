/**
 * The browser pane's steps of one stretch of a turn as ONE step card: the page
 * it ended on, the labels of what was done in order, the last picture and the
 * reference a client needs for "show in the pane". The fold marks steps, it
 * removes none: the first step of a stretch carries `browser.card`, the later
 * ones `browser.foldedInto`; clients draw the card where the first step is and
 * skip the folded ones (thinking between them stays). Steps in the user's own
 * browser make a card of their own: the pane holds neither that page nor a way
 * to it, so the card names the browser and has nothing to show in the pane.
 */

import type { BrowserPaneEngineKind } from "../../tools/browser-pane/browser-pane-engine.js";
import { redactBrowserPaneUrl } from "../../tools/browser-pane/browser-pane-diagnostics.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { browserActionPhrase } from "../formatters/tool-labels-browser.js";
import { isChromeEngineCall } from "../../tools/browser-pane/browser-pane-permission.js";
import { phrase, renderBasePhrase, textPhrase } from "../../display-catalog/render-phrase.js";
import type {
  DisplayPhrase,
  PresentationPhase,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";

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

export interface BrowserStepCardStep {
  stepId: string;
  label: string;
  labelPhrase: DisplayPhrase;
  phase: PresentationPhase;
}

/** Where "show in the pane" goes: select the tab `tabId`, else the open tab on `url` (origin and path), else only reveal the pane. */
export interface BrowserStepCardTarget {
  url: string;
  tabId?: string;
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

const BROWSER_TOOL = "browser";

/** The head line of a browser result is its JSON; whatever follows is a vision note. */
function resultHead(output: string): Record<string, unknown> | undefined {
  const lineEnd = output.indexOf("\n");
  try {
    const parsed: unknown = JSON.parse(lineEnd < 0 ? output : output.slice(0, lineEnd));
    return isRecord(parsed) ? parsed : undefined;
  } catch (error) {
    noteSuppressedError("browser-step-card.resultHead", error, "probe");
    return undefined;
  }
}

/** What a running `browser` call already says: whose browser it is, as soon as its arguments do. */
export function runningBrowserFacts(
  toolName: string,
  args: Record<string, unknown> | undefined,
  complete: boolean
): { browser?: BrowserStepFacts } {
  if (toolName !== BROWSER_TOOL || !args) return {};
  if (isChromeEngineCall(args)) return { browser: { engine: "chrome" } };
  return complete ? { browser: { engine: "pane" } } : {};
}

/** The facts of a finished `browser` call; undefined when the call's arguments are unknown. */
export function browserStepFacts(input: {
  args: Record<string, unknown> | undefined;
  output: string;
  images?: readonly string[] | undefined;
}): BrowserStepFacts | undefined {
  if (!input.args) return undefined;
  const head = resultHead(input.output);
  const url = typeof head?.url === "string" && head.url ? redactBrowserPaneUrl(head.url) : "";
  const change = isRecord(head?.tabChange) ? head.tabChange : undefined;
  const tabId = typeof change?.activeTab === "string" && change.activeTab ? change.activeTab : "";
  const image = input.images?.at(-1);
  const own = isChromeEngineCall(input.args);
  const connection = isRecord(head?.connection) ? head.connection : undefined;
  const name = typeof connection?.browser === "string" ? connection.browser : "";
  return {
    label: browserActionPhrase(input.args),
    ...(url ? { url } : {}),
    ...(tabId && !own ? { tabId } : {}),
    engine: own ? "chrome" : "pane",
    ...(own && name ? { browserName: name } : {}),
    ...(image ? { image } : {})
  };
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).host || undefined;
  } catch (error) {
    noteSuppressedError("browser-step-card.host", error, "probe");
    return undefined;
  }
}

const IN_OWN_BROWSER = "label.in_your_browser";

/** A step's label: the call's own phrase once it finished, else its rail title. The card says whose browser it is, so the label does not. */
function labelOf(step: TurnStepSnapshot): DisplayPhrase {
  const label = step.browser?.label ?? step.phrases?.title ?? textPhrase(step.title);
  const action = label.key === IN_OWN_BROWSER ? label.args?.action : undefined;
  return typeof action === "object" ? action : label;
}

function ownBrowserPhrase(run: readonly TurnStepSnapshot[]): DisplayPhrase | undefined {
  if (!run.some((step) => step.browser?.engine === "chrome")) return undefined;
  const name = run.findLast((step) => step.browser?.browserName)?.browser?.browserName;
  return name ? textPhrase(name) : phrase("browser_card.own");
}

function cardPhase(run: readonly TurnStepSnapshot[]): PresentationPhase {
  const running = run.some((step) => step.phase === "running" || step.phase === "pending");
  return running ? "running" : run[run.length - 1]!.phase;
}

export function buildBrowserStepCard(run: readonly TurnStepSnapshot[]): BrowserStepCard {
  const withUrl = run.findLast((step) => step.browser?.url);
  const host = withUrl?.browser?.url ? hostOf(withUrl.browser.url) : undefined;
  const tabId =
    withUrl?.browser?.tabId ?? run.findLast((step) => step.browser?.tabId)?.browser?.tabId;
  const image = run.findLast((step) => step.browser?.image)?.browser?.image;
  const own = ownBrowserPhrase(run);
  const titlePhrase: DisplayPhrase[] = [
    own ?? { key: "browser" },
    ...(host ? [textPhrase(host)] : []),
    phrase("browser_card.steps", { count: run.length })
  ];
  return {
    stepIds: run.map((step) => step.id),
    phase: cardPhase(run),
    count: run.length,
    ...(host ? { host } : {}),
    title: renderBasePhrase(titlePhrase),
    titlePhrase,
    steps: run.map((step) => {
      const labelPhrase = labelOf(step);
      return {
        stepId: step.id,
        label: renderBasePhrase(labelPhrase),
        labelPhrase,
        phase: step.phase
      };
    }),
    ...(own ? { ownBrowser: renderBasePhrase(own), ownBrowserPhrase: own } : {}),
    ...(withUrl?.browser?.url && !own
      ? { show: { url: withUrl.browser.url, ...(tabId ? { tabId } : {}) } }
      : {}),
    ...(image ? { image } : {})
  };
}

/** The runs of consecutive steps in one browser (thinking between them does not end one, the other browser does). */
function browserRuns(steps: readonly TurnStepSnapshot[]): TurnStepSnapshot[][] {
  const runs: TurnStepSnapshot[][] = [];
  let open: TurnStepSnapshot[] | undefined;
  let engine: BrowserPaneEngineKind | undefined;
  for (const step of steps) {
    if (step.kind === "thinking") continue;
    if (step.kind === "tool" && step.toolName === BROWSER_TOOL) {
      const next = step.browser?.engine;
      if (!open || (engine && next && next !== engine)) {
        runs.push((open = []));
        engine = undefined;
      }
      open.push(step);
      engine ??= next;
    } else {
      open = undefined;
    }
  }
  return runs;
}

/** A folded step per source step and its signature: an unchanged step stays the same object for the patch plane. */
const folded = new WeakMap<TurnStepSnapshot, { signature: string; step: TurnStepSnapshot }>();

function withBrowser(
  source: TurnStepSnapshot,
  extra: Pick<BrowserStepFacts, "foldedInto" | "card">
): TurnStepSnapshot {
  const { card: _card, foldedInto: _folded, ...facts } = source.browser ?? {};
  const signature = JSON.stringify(extra);
  const prior = folded.get(source);
  if (prior?.signature === signature) return prior.step;
  const step = { ...source, browser: { ...facts, ...extra } };
  folded.set(source, { signature, step });
  return step;
}

/**
 * The steps with each browser stretch folded into its card. Idempotent: a
 * step that already carries a card or a fold mark is recomputed from its own
 * facts, so a persisted rail can be folded again after it grew.
 */
export function foldBrowserSteps(steps: readonly TurnStepSnapshot[]): TurnStepSnapshot[] {
  const replaced = new Map<TurnStepSnapshot, TurnStepSnapshot>();
  for (const run of browserRuns(steps)) {
    const [carrier, ...rest] = run as [TurnStepSnapshot, ...TurnStepSnapshot[]];
    replaced.set(carrier, withBrowser(carrier, { card: buildBrowserStepCard(run) }));
    for (const step of rest) replaced.set(step, withBrowser(step, { foldedInto: carrier.id }));
  }
  return steps.map((step) => replaced.get(step) ?? step);
}
