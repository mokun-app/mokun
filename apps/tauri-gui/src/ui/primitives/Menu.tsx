/**
 * App-owned menu chrome (Swift `NSMenu` look on every platform): one surface
 * for session context menus, the in-window application menu (Windows/Linux)
 * and any future right-click menu. Browser-default context menus never show.
 *
 * Geometry quoted from the Swift menu references (42/43-menu-*.png): 24 px
 * item pitch, 13 px ink labels inset 10 px inside a 5 px list padding,
 * right-aligned muted shortcuts, 11 px separator band, 12 px radius. The
 * highlighted row fills with the accent (macOS selection) and flips to white;
 * on Windows it is a neutral wash that keeps the text colour.
 *
 * Keyboard: ArrowUp/Down/Home/End rove, Enter/Space activate, Escape/Tab
 * close (Escape through `useDismissable`). Focus returns to the element focused before the menu opened, then the
 * command runs — Edit commands (Cut/Copy/Paste) keep acting on the editor.
 */

import { prefersReducedMotion } from "../accessibility/prefers-reduced-motion.js";
import type { CSSProperties, JSX, KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  controlSizes,
  opacity,
  elevation,
  layers,
  lineHeights,
  iconSizes,
  sizeStyle,
  roleStyle,
  weights
} from "../theme/tokens.js";
import { useDismissable } from "../accessibility/use-dismissable.js";
import { currentUiPlatform, useUiPlatform } from "../ui-platform.js";
import { MenuTileRowContent, menuTileRowStyle } from "./MenuTileRow.js";

export type MenuEntry =
  | {
      kind: "item";
      id: string;
      label: string;
      shortcut?: string | undefined;
      /** A short muted label at the end of the row where no shortcut is: a state such as "Outdated". */
      hint?: string | undefined;
      /** Phosphor id rendered in a 16 px leading column. */
      icon?: string | undefined;
      disabled?: boolean | undefined;
      destructive?: boolean | undefined;
      /**
       * Rich row (`MenuTileRow` chrome): a muted icon tile, the label and a
       * one-line subtitle; `checked` marks the current destination (accent).
       */
      tile?: { subtitle?: string | undefined; checked?: boolean } | undefined;
      onSelect: () => void;
    }
  | { kind: "separator"; id: string }
  /** Section title; `note` renders a regular-weight explanatory line instead. */
  | { kind: "header"; id: string; label: string; note?: boolean };

/** One menu look for every menu, popup and picker list (`PopupMenuButton`
 *  reuses it): comfortable 32 px rows and 14 px labels, like Claude / ChatGPT
 *  menus — not the dense 22–24 px native rows. */
export const MENU_METRICS = {
  itemHeight: controlSizes.menuRow,
  listPadding: 6,
  itemInsetX: 12,
  radius: 14,
  itemRadius: 8,
  separatorBand: 13,
  minWidth: 220
} as const;

export function menuSurfaceStyle(mode: ThemeMode): CSSProperties {
  const palette = paletteFor(mode);
  // WebKitGTK (2.52) draws a backdrop-filter over a cross-origin iframe unblurred, so a
  // translucent card over the design preview showed the page's text crisply through it.
  const solid = currentUiPlatform() === "linux";
  return {
    minWidth: MENU_METRICS.minWidth,
    padding: MENU_METRICS.listPadding,
    borderRadius: MENU_METRICS.radius,
    background: solid
      ? palette.chromeRaised
      : withAlpha(palette.chromeRaised, mode === "dark" ? 0.94 : opacity.nearSolid),
    backdropFilter: "blur(24px) saturate(1.4)",
    WebkitBackdropFilter: "blur(24px) saturate(1.4)",
    border: `1px solid ${withAlpha(palette.borderSoft, mode === "dark" ? opacity.nearSolid : opacity.strong)}`,
    boxShadow: elevation("popover"),
    color: palette.ink,
    boxSizing: "border-box"
  };
}

/**
 * Entrance motion shared by menus and popovers (Swift popover ≈ 0.18 s
 * ease-out grow from the anchor). Web Animations keep the timing in one
 * place without a stylesheet dependency; reduced motion skips it.
 */
export function animateEntrance(el: HTMLElement | null, origin: string, duration = 160): void {
  if (!el || typeof el.animate !== "function" || prefersReducedMotion()) return;
  el.style.transformOrigin = origin;
  el.animate(
    [
      { opacity: 0, transform: "scale(0.96) translateY(-2px)" },
      { opacity: 1, transform: "scale(1) translateY(0)" }
    ],
    { duration, easing: "cubic-bezier(0.32, 0.72, 0.3, 1)" }
  );
}

type ItemEntry = Extract<MenuEntry, { kind: "item" }>;

/**
 * Item colours. macOS fills the highlighted row with the accent and flips the
 * text to white; Windows flyouts wash the row neutrally and keep the text.
 */
function itemColors(
  palette: ReturnType<typeof paletteFor>,
  entry: ItemEntry,
  highlighted: boolean,
  neutralWash: boolean
): { background: string; color: string; hint: string } {
  const rest = entry.destructive ? palette.danger : palette.ink;
  const color = entry.disabled ? withAlpha(palette.ink, 0.34) : rest;
  if (!highlighted) return { background: "transparent", color, hint: withAlpha(palette.ink, 0.38) };
  if (neutralWash) {
    return {
      background: withAlpha(rest, entry.destructive ? 0.12 : 0.08),
      color,
      hint: withAlpha(palette.ink, 0.5)
    };
  }
  const onFill = entry.destructive ? "#FFFFFF" : palette.onAccent;
  return {
    background: entry.destructive ? palette.danger : palette.accentFill,
    color: entry.disabled ? color : onFill,
    hint: withAlpha(onFill, 0.82)
  };
}

export interface MenuListProps {
  mode: ThemeMode;
  label: string;
  entries: MenuEntry[];
  onClose: () => void;
  /** Initial highlighted item: first enabled, last enabled, or none (mouse). */
  initialFocus?: "first" | "last" | "none";
  style?: CSSProperties;
}

export function MenuList({
  mode,
  label,
  entries,
  onClose,
  initialFocus = "none",
  style
}: MenuListProps): JSX.Element {
  const palette = paletteFor(mode);
  const neutralWash = useUiPlatform() === "windows";
  const listRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<Element | null>(null);
  const enabled = entries
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.kind === "item" && entry.disabled !== true)
    .map(({ index }) => index);
  const [active, setActive] = useState<number>(() =>
    initialFocus === "first"
      ? (enabled[0] ?? -1)
      : initialFocus === "last"
        ? (enabled.at(-1) ?? -1)
        : -1
  );

  useDismissable(listRef, { onEscape: onClose });
  useLayoutEffect(() => {
    previousFocus.current = document.activeElement;
    listRef.current?.focus({ preventScroll: true });
  }, []);

  const activate = (entry: MenuEntry): void => {
    if (entry.kind !== "item" || entry.disabled) return;
    onClose();
    const back = previousFocus.current;
    if (back instanceof HTMLElement && back !== document.body) back.focus({ preventScroll: true });
    entry.onSelect();
  };

  const move = (delta: 1 | -1): void => {
    const at = enabled.indexOf(active);
    const next =
      at < 0
        ? delta > 0
          ? enabled[0]
          : enabled.at(-1)
        : enabled[(at + delta + enabled.length) % enabled.length];
    setActive(next ?? -1);
  };

  const onKeyDown = (event: ReactKeyboardEvent): void => {
    if (event.key === "ArrowDown") move(1);
    else if (event.key === "ArrowUp") move(-1);
    else if (event.key === "Home") setActive(enabled[0] ?? -1);
    else if (event.key === "End") setActive(enabled.at(-1) ?? -1);
    else if (event.key === "Enter" || event.key === " ") {
      const entry = entries[active];
      if (entry) activate(entry);
    } else if (event.key === "Tab") onClose();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={listRef}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      aria-activedescendant={active >= 0 ? `cx-menu-${entries[active]?.id}` : undefined}
      style={{ ...menuSurfaceStyle(mode), ...style }}
    >
      {entries.map((entry, index) => {
        if (entry.kind === "separator") {
          return (
            <div
              key={entry.id}
              role="separator"
              style={{
                height: 1,
                margin: `${(MENU_METRICS.separatorBand - 1) / 2}px ${MENU_METRICS.itemInsetX}px`,
                background: withAlpha(palette.ink, mode === "dark" ? 0.14 : 0.1)
              }}
            />
          );
        }
        if (entry.kind === "header") {
          return (
            <div
              key={entry.id}
              role="presentation"
              style={{
                padding: entry.note ? "4px 6px 8px" : `6px ${MENU_METRICS.itemInsetX}px 2px`,
                ...sizeStyle("caption"),
                lineHeight: lineHeights.badge,
                fontWeight: entry.note ? weights.regular : weights.semibold,
                color: palette.inkMuted
              }}
            >
              {entry.label}
            </div>
          );
        }
        const highlighted = index === active;
        if (entry.tile) {
          const subtitleId = `cx-menu-${entry.id}-subtitle`;
          return (
            <div
              key={entry.id}
              id={`cx-menu-${entry.id}`}
              role="menuitem"
              aria-label={entry.label}
              aria-describedby={entry.tile.subtitle ? subtitleId : undefined}
              aria-current={entry.tile.checked ? "page" : undefined}
              aria-disabled={entry.disabled ? "true" : undefined}
              onMouseEnter={() => setActive(entry.disabled ? -1 : index)}
              onMouseLeave={() => setActive((current) => (current === index ? -1 : current))}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => activate(entry)}
              style={{
                ...menuTileRowStyle(mode, highlighted || entry.tile.checked === true),
                cursor: "default",
                userSelect: "none",
                opacity: entry.disabled ? 0.45 : 1
              }}
            >
              <MenuTileRowContent
                mode={mode}
                glyph={entry.icon ?? "circle"}
                title={entry.label}
                subtitle={entry.tile.subtitle}
                subtitleId={subtitleId}
                active={entry.tile.checked === true}
                trailing={entry.tile.checked ? "check" : null}
              />
            </div>
          );
        }
        const colors = itemColors(palette, entry, highlighted, neutralWash);
        return (
          <div
            key={entry.id}
            id={`cx-menu-${entry.id}`}
            role="menuitem"
            aria-disabled={entry.disabled ? "true" : undefined}
            onMouseEnter={() => setActive(entry.disabled ? -1 : index)}
            onMouseLeave={() => setActive((current) => (current === index ? -1 : current))}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => activate(entry)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              height: MENU_METRICS.itemHeight,
              padding: `0 ${MENU_METRICS.itemInsetX}px`,
              borderRadius: MENU_METRICS.itemRadius,
              background: colors.background,
              color: colors.color,
              ...roleStyle("body", "inherit"),
              cursor: "default",
              userSelect: "none",
              whiteSpace: "nowrap"
            }}
          >
            {entry.icon ? (
              <span style={{ width: 16, display: "inline-flex", justifyContent: "center" }}>
                <PhosphorGlyph id={entry.icon} size={iconSizes.control} />
              </span>
            ) : null}
            <span style={{ flex: 1, minWidth: 0 }}>{entry.label}</span>
            {(entry.shortcut ?? entry.hint) ? (
              <span
                style={{
                  marginInlineStart: 24,
                  ...sizeStyle("bodySmall"),
                  color: colors.hint
                }}
              >
                {entry.shortcut ?? entry.hint}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export interface ContextMenuProps {
  mode: ThemeMode;
  label: string;
  /** Viewport coordinates of the opening pointer (or anchor corner). */
  x: number;
  y: number;
  entries: MenuEntry[];
  onClose: () => void;
  initialFocus?: "first" | "none";
  /** The trigger that opened the menu: presses on it toggle, not dismiss. */
  anchorRef?: RefObject<HTMLElement | null> | undefined;
  /** Fixed surface width (rich tile rows); defaults to content width. */
  width?: number | undefined;
}

/** Pointer-anchored menu, clamped into the viewport, portalled to body. */
export function ContextMenu({
  mode,
  label,
  x,
  y,
  entries,
  onClose,
  initialFocus = "none",
  anchorRef,
  width
}: ContextMenuProps): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });
  useDismissable(hostRef, {
    onOutside: onClose,
    ignore: anchorRef,
    dismissOn: ["blur", "resize"]
  });
  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 6;
    const left = Math.max(margin, Math.min(x, window.innerWidth - rect.width - margin));
    const top =
      y + rect.height + margin > window.innerHeight ? Math.max(margin, y - rect.height) : y;
    setPosition({ left, top });
    animateEntrance(el, `${x - left}px ${y - top}px`, 120);
  }, [x, y]);
  return createPortal(
    <div
      ref={hostRef}
      onContextMenu={(event) => event.preventDefault()}
      style={{ position: "fixed", left: position.left, top: position.top, zIndex: layers.menu }}
    >
      <MenuList
        mode={mode}
        label={label}
        entries={entries}
        onClose={onClose}
        initialFocus={initialFocus}
        {...(width !== undefined ? { style: { width, minWidth: width } } : {})}
      />
    </div>,
    document.body
  );
}
