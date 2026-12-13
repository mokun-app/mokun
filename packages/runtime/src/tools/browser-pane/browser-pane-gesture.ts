/**
 * The user's pointer gestures on a pane page. A `down` presses a button,
 * moves in between drag (Chromium keeps the pressed button on the pointer), an
 * `up` releases it: drag-select, sliders, drag and drop, canvas panning. Held
 * modifier keys go down before the press and up after the release, so a
 * Shift+click or Shift+drag arrives with the modifier on every mouse event.
 *
 * The one rule: a press is always released. `release` lets go of whatever is
 * held, on the page it was pressed on, and clears the hold before it talks to
 * the page — a closed tab or a failing call never leaves a stuck button.
 */

import type { Page } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { BrowserPanePointerButton } from "./browser-pane-types.js";

/** The keys a pointer event may hold, by the names Playwright's keyboard takes. */
const MODIFIER_KEYS = ["Shift", "Control", "Alt", "Meta"] as const;
const MODIFIER_ALIASES: Readonly<Record<string, (typeof MODIFIER_KEYS)[number]>> = {
  ctrl: "Control",
  option: "Alt",
  cmd: "Meta",
  command: "Meta"
};

/** The modifier keys named by `names` (Shift, Control, Alt, Meta and their short forms), each once. */
export function pointerModifiers(names: readonly string[] | undefined): string[] {
  const keys = new Set<string>();
  for (const raw of names ?? []) {
    const lower = raw.trim().toLowerCase();
    const key = MODIFIER_KEYS.find((candidate) => candidate.toLowerCase() === lower);
    const resolved = key ?? MODIFIER_ALIASES[lower];
    if (resolved) keys.add(resolved);
  }
  return [...keys];
}

/**
 * The keys to hold for a press of `button`. Chromium on macOS turns Control
 * plus the left button into a right click (a context menu), so there the
 * modifier a web page reads as "toggle" goes down as Meta, which pages treat
 * alike (`ctrlKey || metaKey`).
 */
function heldKeys(
  names: readonly string[] | undefined,
  button: BrowserPanePointerButton
): string[] {
  const keys = pointerModifiers(names);
  if (process.platform !== "darwin" || button !== "left" || !keys.includes("Control")) return keys;
  return [...new Set(keys.map((key) => (key === "Control" ? "Meta" : key)))];
}

export interface PointerPress {
  x: number;
  y: number;
  button?: BrowserPanePointerButton | undefined;
  clickCount?: number | undefined;
  modifiers?: readonly string[] | undefined;
}

interface HeldPress {
  page: Page;
  button: BrowserPanePointerButton;
  modifiers: string[];
  at: { x: number; y: number };
}

const count = (value: number | undefined): number => Math.max(1, Math.min(3, value ?? 1));

async function releaseModifiers(page: Page, modifiers: readonly string[]): Promise<void> {
  for (const key of [...modifiers].reverse()) {
    await page.keyboard.up(key).catch((error: unknown) => {
      noteSuppressedError("browser-pane-gesture.modifier-up", error, "best-effort");
    });
  }
}

/** A click with held modifier keys, as one press and release. */
export async function clickWithModifiers(page: Page, event: PointerPress): Promise<void> {
  const modifiers = heldKeys(event.modifiers, event.button ?? "left");
  try {
    for (const key of modifiers) await page.keyboard.down(key);
    await page.mouse.click(event.x, event.y, {
      button: event.button ?? "left",
      clickCount: count(event.clickCount)
    });
  } finally {
    await releaseModifiers(page, modifiers);
  }
}

export class BrowserPaneGestures {
  private held: HeldPress | null = null;
  private stale = false;

  /** The page a button is held on, if any. */
  get heldOn(): Page | null {
    return this.held?.page ?? null;
  }

  /** A held button whose release is overdue (a dialog opened, the user's `up` never arrived). */
  get isStale(): boolean {
    return this.held !== null && this.stale;
  }

  markStale(): void {
    this.stale = true;
  }

  async down(page: Page, event: PointerPress): Promise<void> {
    await this.release();
    const button = event.button ?? "left";
    const modifiers = heldKeys(event.modifiers, button);
    this.held = { page, button, modifiers, at: { x: event.x, y: event.y } };
    this.stale = false;
    try {
      for (const key of modifiers) await page.keyboard.down(key);
      await page.mouse.move(event.x, event.y);
      await page.mouse.down({ button, clickCount: count(event.clickCount) });
    } catch (error) {
      await this.release();
      throw error;
    }
  }

  /** Where the pointer was left, so a following `move` is not repeated. */
  noteMoved(x: number, y: number): void {
    if (this.held) this.held.at = { x, y };
  }

  async up(page: Page, event: PointerPress): Promise<void> {
    const held = this.held;
    if (!held) return;
    if (held.page !== page) {
      await this.release();
      return;
    }
    this.held = null;
    this.stale = false;
    try {
      if (held.at.x !== event.x || held.at.y !== event.y) await page.mouse.move(event.x, event.y);
      await page.mouse.up({ button: held.button, clickCount: count(event.clickCount) });
    } finally {
      await releaseModifiers(page, held.modifiers);
    }
  }

  /** Let go of the held button where the pointer is; never throws. */
  async release(): Promise<void> {
    const held = this.held;
    this.held = null;
    this.stale = false;
    if (!held || held.page.isClosed()) return;
    try {
      await held.page.mouse.up({ button: held.button });
    } catch (error) {
      noteSuppressedError("browser-pane-gesture.release", error, "best-effort");
    }
    await releaseModifiers(held.page, held.modifiers);
  }
}
