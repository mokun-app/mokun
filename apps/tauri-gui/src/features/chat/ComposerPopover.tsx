/**
 * Anchored composer popover — the React stand-in for the Swift toolbar
 * `.popover(arrowEdge: .top)` + `ComposerPopoverScaffold`: a 280pt card that
 * rises above its trigger with a centered arrow, an 11pt muted title, the
 * picker content, and an optional divider + gear footer. NSMenu-style lists
 * (agent mode) use the shared `PopupMenuButton` primitive instead.
 *
 * One owner for dismissal (outside press, Escape → focus returns to the
 * trigger), roving arrow-key focus across `[data-popover-item]` rows, and
 * viewport clamping so an edge trigger never pushes the card off-window.
 */

import { Divider } from "../../ui/primitives/Divider.js";
import type { JSX, KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  elevation,
  layers,
  lineHeights,
  iconSizes,
  controlSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { useDismissable } from "../../ui/accessibility/use-dismissable.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";

export interface ComposerPopoverFooter {
  label: string;
  onClick: () => void;
}

export interface ComposerPopoverAnchorProps {
  mode: ThemeMode;
  open: boolean;
  onClose: () => void;
  /** The toolbar control the card points at. */
  trigger: ReactNode;
  /** Accessible name of the popover surface. */
  label: string;
  /** `menu` for pickers; `dialog` for read-only content without menu items. */
  role?: "menu" | "dialog";
  title?: string | undefined;
  /** A panel opened from a menu: its heading and the way back (Swift `ComposerPopoverScaffold`). */
  back?: { heading: string; onBack: () => void } | undefined;
  footer?: ComposerPopoverFooter | undefined;
  width?: number;
  /**
   * Horizontal alignment of the card relative to its trigger: `start` for
   * controls at the composer's leading edge, `end` at its trailing edge, so
   * the card stays inside the (clipped) detail column.
   */
  align?: "start" | "center" | "end";
  /**
   * `top` rises above the trigger (composer toolbar); `bottom` drops below it
   * for triggers near the top of a scrolling pane (settings pickers), where a
   * card above would be clipped.
   */
  side?: "top" | "bottom";
  children: ReactNode;
}

function PopoverBackHeader({
  mode,
  back
}: {
  mode: ThemeMode;
  back: { heading: string; onBack: () => void };
}): JSX.Element {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, margin: "0 0 10px -4px" }}>
      <ToolbarButton
        mode={mode}
        label={uiText("chat.addMenu.back")}
        glyph="caret-left"
        size={controlSizes.miniIcon}
        data-popover-item=""
        onClick={back.onBack}
      />
      <span
        style={{
          ...sizeStyle("body", "semibold"),
          color: paletteFor(mode).ink,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis"
        }}
      >
        {back.heading}
      </span>
    </div>
  );
}

function PopoverTitle({ mode, title }: { mode: ThemeMode; title: string }): JSX.Element {
  return (
    <p
      style={{
        margin: "0 0 10px",
        ...sizeStyle("caption"),
        lineHeight: lineHeights.badge,
        color: paletteFor(mode).inkMuted
      }}
    >
      {title}
    </p>
  );
}

function PopoverFooter({
  mode,
  footer
}: {
  mode: ThemeMode;
  footer: ComposerPopoverFooter;
}): JSX.Element {
  return (
    <>
      <Divider mode={mode} style={{ margin: "10px 0" }} />
      <button
        type="button"
        data-popover-item=""
        onClick={footer.onClick}
        className="cx-composer-footer"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: 0,
          ...sizeStyle("bodySmall", "medium"),
          color: paletteFor(mode).accent
        }}
      >
        <PhosphorGlyph id="gear" size={iconSizes.inline} />
        {footer.label}
      </button>
    </>
  );
}

const ARROW_W = 22;
const ARROW_H = 10;
const EDGE_MARGIN = 8;

export function ComposerPopoverAnchor({
  mode,
  open,
  onClose,
  trigger,
  label,
  role = "menu",
  title,
  back,
  footer,
  width = 280,
  align = "center",
  side = "top",
  children
}: ComposerPopoverAnchorProps): JSX.Element {
  const palette = paletteFor(mode);
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [shift, setShift] = useState(0);

  useLayoutEffect(() => {
    if (!open) {
      setShift(0);
      return;
    }
    const card = cardRef.current;
    if (!card || typeof window === "undefined") return;
    const rect = card.getBoundingClientRect();
    const viewport = window.innerWidth;
    const base = rect.left - shift;
    const overflowLeft = EDGE_MARGIN - base;
    const overflowRight = base + rect.width - (viewport - EDGE_MARGIN);
    const next = overflowLeft > 0 ? overflowLeft : overflowRight > 0 ? -overflowRight : 0;
    if (next !== shift) setShift(next);
    // Measured once per open; the anchor does not move while the card shows.
  }, [open]);

  useEffect(() => {
    if (open) cardRef.current?.focus({ preventScroll: true });
  }, [open]);
  useDismissable(anchorRef, {
    active: open,
    onEscape: () => {
      onClose();
      anchorRef.current?.querySelector<HTMLElement>("[data-popover-trigger]")?.focus();
    },
    onOutside: onClose
  });

  const onCardKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const card = cardRef.current;
    if (!card) return;
    const items = [...card.querySelectorAll<HTMLElement>("[data-popover-item]:not(:disabled)")];
    if (items.length === 0) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    let next = 0;
    if (event.key === "End") next = items.length - 1;
    else if (event.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % items.length;
    else if (event.key === "ArrowUp")
      next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    items[next]?.focus();
    items[next]?.scrollIntoView?.({ block: "nearest" });
  };

  const edge = mode === "dark" ? withAlpha("#FFFFFF", 0.1) : withAlpha(palette.shadowInk, 0.11);
  const anchorWidth = anchorRef.current?.offsetWidth || 34;
  const horizontal =
    align === "end"
      ? { right: -shift }
      : align === "start"
        ? { left: shift }
        : { left: `calc(50% - ${width / 2}px + ${shift}px)` };
  const arrowCenter =
    align === "end"
      ? width - anchorWidth / 2 - shift
      : align === "start"
        ? anchorWidth / 2 - shift
        : width / 2 - shift;
  const arrowLeft = arrowCenter - ARROW_W / 2;

  return (
    <span ref={anchorRef} style={{ position: "relative", display: "inline-flex", flexShrink: 0 }}>
      {trigger}
      {open ? (
        <div
          ref={cardRef}
          role={role}
          aria-label={label}
          tabIndex={-1}
          className="cx-pop-in cx-composer-popover"
          onKeyDown={onCardKeyDown}
          style={{
            position: "absolute",
            ...(side === "top"
              ? { bottom: `calc(100% + ${ARROW_H + 2}px)` }
              : { top: `calc(100% + ${ARROW_H + 2}px)` }),
            ...horizontal,
            width,
            zIndex: layers.popover,
            boxSizing: "border-box",
            padding: 12,
            borderRadius: radii.bubble,
            background: palette.panelBackground,
            border: `1px solid ${edge}`,
            boxShadow: elevation("popover"),
            transformOrigin: `${arrowCenter}px ${side === "top" ? "bottom" : "top"}`,
            fontFamily: fontStacks.chrome,
            textAlign: "start"
          }}
        >
          {back ? <PopoverBackHeader mode={mode} back={back} /> : null}
          {title ? <PopoverTitle mode={mode} title={title} /> : null}
          {children}
          {footer ? <PopoverFooter mode={mode} footer={footer} /> : null}
          <svg
            aria-hidden="true"
            width={ARROW_W}
            height={ARROW_H + 1}
            viewBox={`0 0 ${ARROW_W} ${ARROW_H + 1}`}
            style={{
              position: "absolute",
              left: arrowLeft,
              ...(side === "top"
                ? { bottom: -(ARROW_H + 1) }
                : { top: -(ARROW_H + 1), transform: "scaleY(-1)" }),
              overflow: "visible"
            }}
          >
            <rect x={0} y={-0.5} width={ARROW_W} height={1.6} fill={palette.panelBackground} />
            <path
              d={`M0 0 C5 0 7.5 1.5 9 5.5 L9.9 8.6 C10.3 9.8 11.7 9.8 12.1 8.6 L13 5.5 C14.5 1.5 17 0 ${ARROW_W} 0`}
              fill={palette.panelBackground}
              stroke={edge}
              strokeWidth={1}
            />
          </svg>
        </div>
      ) : null}
    </span>
  );
}
