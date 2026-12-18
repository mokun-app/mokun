/**
 * Modal surfaces — the one owner of the refined modal look (Swift sheet /
 * `NSAlert` chrome): a dimmed + blurred `MODAL_BACKDROP`, a radius-18 panelBackground card
 * with a borderSoft 0.9 stroke and a soft two-layer shadow, `cx-pop-in`
 * entrance. `ModalSurface` owns the behavior every modal shares — scrim and
 * Escape dismissal, `aria-modal`, initial focus and focus containment via
 * `focus-manager.ts` (Tab wraps inside; focus returns to the trigger on
 * close). `Dialog` adds the inspector-style heading (optional icon tile,
 * 13px title, 11px subtitle, borderless close button) over a scrolling body
 * and an optional footer; `AlertDialog` and bespoke sheets (New project,
 * registry skill detail) sit on `ModalSurface` directly.
 */

import type { CSSProperties, JSX, ReactNode } from "react";
import { useRef } from "react";
import { createPortal } from "react-dom";
import { useDismissable } from "../accessibility/use-dismissable.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  elevation,
  layers,
  lineHeights,
  roleStyle,
  sizeStyle
} from "../theme/tokens.js";
import { IconTile, ToolbarButton } from "./ToolbarButton.js";
import { uiText } from "../../i18n/ui-text.js";
import { DialogActions } from "./DialogActions.js";
import { paddingBox } from "../../ui/theme/logical-box.js";

/** Shared modal chrome values (AlertDialog's refined surface). */
export const MODAL_SURFACE = {
  radius: radii.emptyCard,
  strokeAlpha: 0.9,
  shadow: elevation("modal"),
  /** Soft internal divider under a header / above a footer. */
  dividerAlpha: 0.75
} as const;

/** What sits behind every dialog, palette and lightbox: the window dimmed and blurred (palette contract `backdrop`). */
export const MODAL_BACKDROP: CSSProperties = {
  background: "var(--mokun-scrim)",
  backdropFilter: "blur(var(--mokun-backdrop-blur))",
  WebkitBackdropFilter: "blur(var(--mokun-backdrop-blur))"
};

/**
 * Marks a `MODAL_BACKDROP` that covers the whole window: while one is up, a translucent
 * window ground turns opaque (`globals.css`). The backdrop element fades itself in, never
 * an ancestor: an animated ancestor becomes the blur's backdrop root and the blur sees nothing.
 */
export const WINDOW_BACKDROP_ATTRIBUTE = "data-window-backdrop";

/** Card style of every modal panel; callers add size and layout. */
export function modalPanelStyle(mode: ThemeMode): CSSProperties {
  const palette = paletteFor(mode);
  return {
    boxSizing: "border-box",
    background: palette.panelBackground,
    color: palette.ink,
    border: `1px solid ${withAlpha(palette.borderSoft, MODAL_SURFACE.strokeAlpha)}`,
    borderRadius: MODAL_SURFACE.radius,
    boxShadow: MODAL_SURFACE.shadow
  };
}

/** Hairline between a modal's header/body/footer. */
export function ModalDivider({ mode }: { mode: ThemeMode }): JSX.Element {
  return (
    <div
      aria-hidden="true"
      style={{
        height: 1,
        flexShrink: 0,
        background: withAlpha(paletteFor(mode).borderSoft, MODAL_SURFACE.dividerAlpha)
      }}
    />
  );
}

export interface ModalSurfaceProps {
  mode: ThemeMode;
  /** Accessible name of the panel. */
  label: string;
  role?: "dialog" | "alertdialog";
  /** Escape / scrim. */
  onDismiss: () => void;
  /** False while a mutation is in flight: Escape and the scrim do nothing. */
  dismissible?: boolean;
  /** Picks the element focused on open; defaults to the panel itself. */
  initialFocus?: (panel: HTMLElement) => HTMLElement | null;
  zIndex?: number;
  /** Size/layout of the panel, merged over `modalPanelStyle`. */
  panelStyle?: CSSProperties;
  children: ReactNode;
}

export function ModalSurface({
  mode,
  label,
  role = "dialog",
  onDismiss,
  dismissible = true,
  initialFocus,
  zIndex = layers.modal,
  panelStyle,
  children
}: ModalSurfaceProps): JSX.Element {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useDismissable(panelRef, {
    onEscape: () => {
      if (dismissible) onDismiss();
    },
    trapFocus: true,
    initialFocus: (panel) => initialFocus?.(panel) ?? null
  });

  // On <body>: a fixed scrim inside the transcript is clipped by its fade mask.
  return createPortal(
    <div
      {...{ [WINDOW_BACKDROP_ATTRIBUTE]: "" }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && dismissible) onDismiss();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex,
        ...MODAL_BACKDROP,
        display: "flex",
        alignItems: "center",
        justifyContent: "center"
      }}
    >
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className="cx-pop-in"
        style={{ ...modalPanelStyle(mode), ...panelStyle }}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}

export interface DialogProps {
  mode: ThemeMode;
  title: string;
  /** 11px muted line under the title. */
  subtitle?: string | undefined;
  /** Heading tile glyph (Phosphor id); no tile when absent. */
  glyph?: string | undefined;
  onClose: () => void;
  /** False while a mutation is in flight (close button disabled, Escape ignored). */
  dismissible?: boolean;
  children: ReactNode;
  /** Action row below the body, separated by a soft divider. */
  footer?: ReactNode;
  width?: number;
  /** Element that takes focus on open; the panel itself when absent or null. */
  initialFocus?: (panel: HTMLElement) => HTMLElement | null;
}

export function Dialog({
  mode,
  title,
  subtitle,
  glyph,
  onClose,
  dismissible = true,
  children,
  footer,
  width = 560,
  initialFocus
}: DialogProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <ModalSurface
      mode={mode}
      label={title}
      onDismiss={onClose}
      dismissible={dismissible}
      {...(initialFocus ? { initialFocus } : {})}
      panelStyle={{
        width: `min(${width}px, calc(100vw - 48px))`,
        maxHeight: "calc(100vh - 96px)",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden"
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          ...paddingBox("14px 12px", "16px", "12px"),
          flexShrink: 0
        }}
      >
        {glyph ? <IconTile mode={mode} glyph={glyph} /> : null}
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <h2
            style={{
              margin: 0,
              ...roleStyle("body", "semibold"),
              color: palette.ink,
              overflowWrap: "anywhere"
            }}
          >
            {title}
          </h2>
          {subtitle ? (
            <span
              style={{
                ...sizeStyle("caption", "medium"),
                lineHeight: lineHeights.badge,
                color: palette.inkMuted,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {subtitle}
            </span>
          ) : null}
        </div>
        <ToolbarButton
          mode={mode}
          label={uiText("app.ui.closeDialog")}
          glyph="x"
          disabled={!dismissible}
          onClick={onClose}
        />
      </div>
      <ModalDivider mode={mode} />
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "14px 16px 16px" }}>
        {children}
      </div>
      {footer ? (
        <>
          <ModalDivider mode={mode} />
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              flexWrap: "wrap",
              gap: 8,
              padding: "12px 16px",
              flexShrink: 0
            }}
          >
            <DialogActions>{footer}</DialogActions>
          </div>
        </>
      ) : null}
    </ModalSurface>
  );
}
