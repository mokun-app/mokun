/**
 * What the page looks like right after an action, in one short line: the
 * focused field, an open dialog, a live alert, and the state of the element
 * that was acted on. It answers "did that work" without a follow-up snapshot;
 * the full page stays one `snapshot` away. Every probe is raced and swallows
 * its own error — an answer line must never fail or stall the action.
 */

import type { CDPSession, Locator, Page } from "playwright";
import { capText } from "./browser-pane-text.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { scaleToolBudget } from "../../utils/tool-call-context.js";

/** Whether the tab's history has a step back / forward; undefined when it cannot be read (the old flags stay). */
export async function readHistoryFlags(
  cdp: CDPSession
): Promise<{ canGoBack: boolean; canGoForward: boolean } | undefined> {
  try {
    const history = (await cdp.send("Page.getNavigationHistory")) as {
      currentIndex: number;
      entries: unknown[];
    };
    return {
      canGoBack: history.currentIndex > 0,
      canGoForward: history.currentIndex < history.entries.length - 1
    };
  } catch (error) {
    console.warn(`[browser-pane] navigation history unavailable: ${unknownErrorMessage(error)}`);
    return undefined;
  }
}

/**
 * Longest state line, in Latin-character equivalents at the default window.
 * @provenance cap
 */
const STATE_LINE_MAX_CHARS = 400;

/**
 * How long a probe may take before the answer goes out without it.
 * @provenance design
 */
export const PROBE_RACE_MS = 750;

/**
 * Race a page read so a wedged CDP connection or a page dialog cannot hang the
 * caller; undefined once `ms` passed (the read keeps running, its failure is observed).
 */
export function racePageRead<T>(
  read: Promise<T>,
  ms: number = PROBE_RACE_MS
): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
    timer.unref?.();
  });
  return Promise.race([read, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// A string expression runs in the page context without DOM types in this
// compilation unit (the same shape render-export.ts uses for its scripts).
const PAGE_STATE_SCRIPT = `(() => {
  const clean = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const roleOf = (el) => {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit;
    const tag = el.tagName;
    if (tag === "A") return "link";
    if (tag === "BUTTON") return "button";
    if (tag === "SELECT") return "combobox";
    if (tag === "INPUT") {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (type === "checkbox" || type === "radio") return type;
      if (type === "submit" || type === "button" || type === "reset") return "button";
      return "textbox";
    }
    return tag === "TEXTAREA" ? "textbox" : tag.toLowerCase();
  };
  const nameOf = (el) => clean(el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("title") || el.innerText || "").slice(0, 60);
  const out = {};
  const active = document.activeElement;
  if (active && active !== document.body && active !== document.documentElement) {
    const secret = active.tagName === "INPUT" && (active.getAttribute("type") || "").toLowerCase() === "password";
    const value = !secret && "value" in active ? clean(String(active.value)).slice(0, 60) : "";
    out.focus = { role: roleOf(active), name: nameOf(active), ...(value ? { value } : {}) };
  }
  const dialogs = [...document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open]')].filter(visible);
  const dialog = dialogs[dialogs.length - 1];
  if (dialog) {
    const heading = dialog.querySelector("h1,h2,h3,[role='heading']");
    out.dialog = clean(dialog.getAttribute("aria-label") || (heading && heading.innerText) || "").slice(0, 60);
  }
  const alerts = [...document.querySelectorAll('[role="alert"],[role="status"],[aria-live="assertive"]')]
    .filter(visible).map((el) => clean(el.innerText)).filter(Boolean);
  if (alerts.length) out.alert = alerts.slice(0, 2).join(" / ").slice(0, 160);
  return out;
})()`;

/** The slice of the acted-on element the probe reads (this unit compiles without DOM types). */
interface ProbedElement {
  getAttribute(name: string): string | null;
  checked?: unknown;
  disabled?: unknown;
}

/** Runs in the page: the ARIA state flags of the element, plus its native checked / disabled. */
function readTargetState(element: ProbedElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ["expanded", "checked", "selected", "pressed"]) {
    const value = element.getAttribute("aria-" + key);
    if (value !== null) out[key] = value;
  }
  if (out.checked === undefined && typeof element.checked === "boolean") {
    out.checked = String(element.checked);
  }
  if (element.disabled === true) out.disabled = "true";
  return out;
}

interface PageStateProbe {
  focus?: { role: string; name: string; value?: string };
  dialog?: string;
  alert?: string;
}

function quoted(value: string): string {
  return `“${value}”`;
}

async function probe<T>(site: string, run: () => Promise<T>): Promise<T | undefined> {
  return racePageRead(
    run().catch((error: unknown) => {
      noteSuppressedError(site, error, "probe");
      return undefined;
    })
  );
}

/** The state line after an action on `target` (when it acted on one); undefined when nothing is worth saying. */
export async function describePageAfterAction(
  page: Page,
  target?: Locator
): Promise<string | undefined> {
  const [state, targetState] = await Promise.all([
    probe("browser-pane-page-state.page", () => page.evaluate<PageStateProbe>(PAGE_STATE_SCRIPT)),
    target
      ? probe("browser-pane-page-state.target", () =>
          target.evaluate(
            readTargetState as (element: never) => Record<string, string>,
            undefined,
            {
              timeout: PROBE_RACE_MS
            }
          )
        )
      : Promise.resolve(undefined)
  ]);
  const parts: string[] = [];
  if (targetState && Object.keys(targetState).length > 0) {
    parts.push(
      `target ${Object.entries(targetState)
        .map(([key, value]) => `${key}=${value}`)
        .join(" ")}`
    );
  }
  if (state?.focus) {
    const { role, name, value } = state.focus;
    parts.push(
      `focus ${role}${name ? ` ${quoted(name)}` : ""}${value ? ` value=${quoted(value)}` : ""}`
    );
  }
  if (state?.dialog !== undefined)
    parts.push(`dialog${state.dialog ? ` ${quoted(state.dialog)}` : ""} open`);
  if (state?.alert) parts.push(`alert ${quoted(state.alert)}`);
  if (parts.length === 0) return undefined;
  return `now: ${capText(parts.join("; "), scaleToolBudget(STATE_LINE_MAX_CHARS)).text}`;
}

/** Join an action's own note with the page-state line. */
export function joinDetail(...parts: Array<string | undefined>): string | undefined {
  const present = parts.filter((part): part is string => Boolean(part));
  return present.length > 0 ? present.join(" | ") : undefined;
}
