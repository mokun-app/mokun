/**
 * What the agent is about to do on the page (`BrowserPaneState.agentIntent`):
 * the verb and the target's rectangle in viewport CSS px, published once the
 * target is resolved and before the action runs, so a client can draw the
 * cursor and the target frame while the action happens. Publishing never
 * delays the action: a target that cannot be measured simply publishes
 * nothing.
 *
 * Page-level actions announce through an ambient sink the host opens around
 * each of its actions (`withIntentSink`); outside one (the user's input, tests)
 * an announcement does nothing. A batch or an Ablauf replay names its position
 * with `withIntentStep`, the only place a total is known.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import type { Page } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { ResolvedTarget } from "./browser-pane-targets.js";
import { paneDeadlineMs } from "./browser-pane-deadline.js";
import type {
  BrowserPaneAgentIntent,
  BrowserPaneIntentVerb,
  BrowserPaneRegion,
  BrowserPaneViewport
} from "./browser-pane-types.js";

/** The intent a page-level action hands to the host's sink. */
export type BrowserPaneIntentInput = Pick<BrowserPaneAgentIntent, "verb" | "rect"> &
  Partial<Pick<BrowserPaneAgentIntent, "to" | "step">>;

type IntentSink = (intent: BrowserPaneIntentInput) => void;
type IntentStep = NonNullable<BrowserPaneAgentIntent["step"]>;

const sinkScope = new AsyncLocalStorage<IntentSink>();
const stepScope = new AsyncLocalStorage<IntentStep>();

/**
 * An intent is dropped from the state once it is this old: the age of
 * `lastAction`'s caption window, so a client that missed a push still finds it.
 * @provenance derived
 */
const INTENT_STATE_MAX_MS = 8_000;

/** Announcements inside `run` reach `sink`. */
export function withIntentSink<T>(sink: IntentSink, run: () => Promise<T>): Promise<T> {
  return sinkScope.run(sink, run);
}

/** Announcements inside `run` carry this position (1-based `index` of `total`). */
export function withIntentStep<T>(step: IntentStep, run: () => Promise<T>): Promise<T> {
  return stepScope.run(step, run);
}

/** The position of the batch or replay step being run, if any. */
export function currentIntentStep(): IntentStep | undefined {
  return stepScope.getStore();
}

type Located = Exclude<ResolvedTarget, { kind: "missing" }>;

function inside(box: BrowserPaneRegion, viewport: BrowserPaneViewport): boolean {
  return (
    box.x >= 0 &&
    box.y >= 0 &&
    box.x + box.width <= viewport.width &&
    box.y + box.height <= viewport.height
  );
}

function rounded(box: BrowserPaneRegion): BrowserPaneRegion {
  return {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.width),
    height: Math.round(box.height)
  };
}

/**
 * The target's rectangle in the viewport: a point as given, an element's box.
 * An element outside the viewport is scrolled into view first, as the action
 * would do anyway (`scroll` itself is left alone).
 */
async function measure(
  target: Located,
  viewport: BrowserPaneViewport,
  verb: BrowserPaneIntentVerb
): Promise<BrowserPaneRegion | undefined> {
  if (target.kind === "point") return { x: target.x, y: target.y, width: 0, height: 0 };
  const timeout = paneDeadlineMs("action");
  let box = await target.locator.boundingBox({ timeout });
  if (box && verb !== "scroll" && !inside(box, viewport)) {
    await target.locator.scrollIntoViewIfNeeded({ timeout });
    box = await target.locator.boundingBox({ timeout });
  }
  return box ? rounded(box) : undefined;
}

/**
 * Tell the host what is about to happen to `target` (and, for a drag, where it
 * is carried to). Never throws and never fails the action.
 */
export async function announceIntent(
  verb: BrowserPaneIntentVerb,
  target: Located,
  viewport: BrowserPaneViewport,
  to?: Located
): Promise<void> {
  const sink = sinkScope.getStore();
  if (!sink) return;
  try {
    const rect = await measure(target, viewport, verb);
    if (!rect) return;
    const end = to ? await measure(to, viewport, verb) : undefined;
    const step = stepScope.getStore();
    sink({ verb, rect, ...(end ? { to: end } : {}), ...(step ? { step } : {}) });
  } catch (error) {
    noteSuppressedError("browser-pane-intent.measure", error, "probe");
  }
}

/** The part of the page session an action's intent needs: its tab. */
interface IntentSession {
  page: Page;
  logsOf(): { tabId: string } | undefined;
}

interface Published {
  intent: Omit<BrowserPaneAgentIntent, "ageMs">;
  at: number;
  page: Page;
}

/** The current intent of the pane and what ends it. */
export class BrowserPaneIntentTracker {
  private seq = 0;
  private current: Published | undefined;

  constructor(private readonly onChange: () => void) {}

  /** The newest intent supersedes the one before it. */
  publish(input: BrowserPaneIntentInput, page: Page, tabId: string | undefined): void {
    this.seq += 1;
    this.current = {
      intent: { seq: this.seq, ...input, ...(tabId ? { tabId } : {}) },
      at: Date.now(),
      page
    };
    this.onChange();
  }

  /**
   * Run one agent action: whatever the last one aimed at is over (no push of
   * its own; the action's own push carries it), and the action's page-level
   * announcements publish here.
   */
  during<T>(session: IntentSession, run: () => Promise<T>): Promise<T> {
    this.current = undefined;
    return withIntentSink(
      (intent) => this.publish(intent, session.page, session.logsOf()?.tabId),
      run
    );
  }

  /** Forget the intent and tell the clients. */
  clear(): void {
    if (!this.current) return;
    this.current = undefined;
    this.onChange();
  }

  /** The tab's main frame navigating ends its intent. */
  watch(page: Page): void {
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame() && this.current?.page === page) this.clear();
    });
  }

  /** The intent as the state shows it: of the active tab, and not old. */
  view(active: Page, now: number = Date.now()): BrowserPaneAgentIntent | undefined {
    const { current } = this;
    if (!current || current.page !== active) return undefined;
    const ageMs = now - current.at;
    return ageMs <= INTENT_STATE_MAX_MS ? { ...current.intent, ageMs } : undefined;
  }
}
