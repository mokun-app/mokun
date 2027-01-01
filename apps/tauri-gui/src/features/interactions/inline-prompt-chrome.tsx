/**
 * Shared chrome of the composer-owned prompts: the plan-approval card keeps
 * the Swift card (12pt padding, radius 14 panelBackground, accent 0.28
 * stroke, a soft drop shadow); the permission and ask-user bodies live in the
 * composer dock, which is their card. Inner wells sit on chromeRaised 0.9 with
 * a borderSoft 0.85 stroke. Plus the window-level shortcut owner the dock
 * prompts need (Swift `.keyboardShortcut` on Allow / Always / Deny).
 */

import type { CSSProperties, JSX, ReactNode } from "react";
import { createContext, useContext, useEffect, useRef } from "react";
import { IconTile } from "../../ui/primitives/ToolbarButton.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  elevation,
  tileSizes,
  lineHeights,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";

export function inlinePromptCardStyle(mode: ThemeMode): CSSProperties {
  const palette = paletteFor(mode);
  return {
    display: "flex",
    flexDirection: "column",
    gap: 10,
    padding: 12,
    boxSizing: "border-box",
    borderRadius: radii.card,
    background: palette.panelBackground,
    border: `1px solid ${withAlpha(palette.accentFill, 0.28)}`,
    boxShadow: elevation("overlay")
  };
}

/** The ask hosted in the composer dock: the dock is the card, so the body has no chrome of its own. */
export function inlinePromptBodyStyle(): CSSProperties {
  return { display: "flex", flexDirection: "column", gap: 10, boxSizing: "border-box" };
}

export function inlinePromptWellStyle(mode: ThemeMode): CSSProperties {
  const palette = paletteFor(mode);
  return {
    boxSizing: "border-box",
    padding: "8px 10px",
    borderRadius: radii.control,
    background: withAlpha(palette.chromeRaised, 0.9),
    border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`
  };
}

/** Icon tile + 13px semibold title + one-line 11px muted subtitle (+ trailing). */
export function InlinePromptHeader({
  mode,
  glyph,
  title,
  subtitle,
  trailing
}: {
  mode: ThemeMode;
  glyph: string;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
      <span style={{ paddingTop: 1 }}>
        <IconTile mode={mode} glyph={glyph} size={tileSizes.md} />
      </span>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ ...roleStyle("body", "semibold"), color: palette.ink }}>{title}</div>
        {subtitle ? (
          <div
            style={{
              ...sizeStyle("caption"),
              lineHeight: lineHeights.badge,
              color: palette.inkMuted,
              overflowWrap: "anywhere"
            }}
          >
            {subtitle}
          </div>
        ) : null}
      </div>
      {trailing}
    </div>
  );
}

/** Muted key hint inside a button label (Swift "⏎" / "A" / "esc"). */
export function KeyHint({ children }: { children: ReactNode }): JSX.Element {
  return (
    <span aria-hidden="true" style={{ ...sizeStyle("caption", "medium"), opacity: 0.72 }}>
      {children}
    </span>
  );
}

export interface PromptShortcuts {
  onEnter?: (() => void) | undefined;
  onEscape?: (() => void) | undefined;
  /** Lower-case single letters or digits → action (e.g. `a` = Always, `1` = the first option). */
  letters?: Readonly<Record<string, () => void>> | undefined;
  /**
   * Enter and the letters stay inert for this long after the prompt appears
   * (or `armKey` changes), so a keystroke aimed at the composer cannot answer
   * it. Escape is never delayed.
   */
  armDelayMs?: number | undefined;
  /** A new value restarts the arm delay (the next prompt in the queue). */
  armKey?: string | undefined;
}

/**
 * A prompt that grants a permission ignores bare keys for a beat.
 * @provenance design
 */
export const PERMISSION_ARM_DELAY_MS = 400;

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function isActivatable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest('button, a[href], [role="button"], [role="menuitem"], [role="option"]') !== null
  );
}

const PromptSurfaceContext = createContext(true);

/**
 * Wraps a subtree that stays mounted while it is not on screen (the chat under
 * a page or beside an exclusive companion): prompts inside take no shortcuts
 * then, so no key answers a question nobody can see.
 */
export function PromptSurface({
  hidden,
  children
}: {
  hidden: boolean;
  children: ReactNode;
}): JSX.Element {
  const outer = useContext(PromptSurfaceContext);
  return (
    <PromptSurfaceContext.Provider value={outer && !hidden}>
      {children}
    </PromptSurfaceContext.Provider>
  );
}

/** The prompts on screen, as the empty message field reaches them. */
const composerAnswers = new Set<(key: string) => boolean>();

/** Gives a key typed into the empty message field to the prompt over it; true when that answered it. */
export function answerPromptFromComposer(key: string): boolean {
  if (key !== "Enter" && key !== "Escape" && !/^[1-9]$/.test(key)) return false;
  return [...composerAnswers].some((answer) => answer(key));
}

/** Open transient surfaces whose own Escape / Enter must win. */
const TRANSIENT_SURFACES = '[aria-modal="true"], [role="menu"], [role="listbox"]';

/**
 * Window-level prompt shortcuts, the lowest-priority key owner: the
 * listener sits on `window`, so any document-level handler that consumed
 * the key (`preventDefault`) wins. They never fire while the user types in
 * a field (Enter there sends the draft; only the empty message field hands its
 * key over, `answerPromptFromComposer`), while a modal,
 * menu or list popup is open, on Enter while a button holds focus (that
 * button's own activation wins), or while its `PromptSurface` is hidden.
 */
export function usePromptShortcuts(enabled: boolean, shortcuts: PromptShortcuts): void {
  const latest = useRef(shortcuts);
  latest.current = shortcuts;
  const armKey = shortcuts.armKey;
  const onScreen = useContext(PromptSurfaceContext);
  useEffect(() => {
    if (!enabled || !onScreen) return;
    const shownAt = performance.now();
    const answer = (key: string, focused: EventTarget | null = null): boolean => {
      if (document.querySelector(TRANSIENT_SURFACES)) return false;
      const { onEnter, onEscape, letters, armDelayMs = 0 } = latest.current;
      if (key !== "Escape" && performance.now() - shownAt < armDelayMs) return false;
      let action: (() => void) | undefined;
      if (key === "Enter") action = isActivatable(focused) ? undefined : onEnter;
      else if (key === "Escape") action = onEscape;
      else if (key.length === 1) action = letters?.[key.toLowerCase()];
      action?.();
      return action !== undefined;
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditable(event.target)) return;
      if (event.shiftKey && event.key.length === 1) return;
      if (answer(event.key, event.target)) event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    composerAnswers.add(answer);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      composerAnswers.delete(answer);
    };
  }, [enabled, onScreen, armKey]);
}
