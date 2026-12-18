/**
 * The one palette card both ⌘K search and Go to File draw: scrim + panel,
 * the 40 px field row, group header, result-row frame, status line and key
 * hint footer. Callers bring the engine (rows, ranking, keys); the look lives
 * here only.
 */

import type {
  InputHTMLAttributes,
  JSX,
  KeyboardEventHandler,
  MouseEvent,
  ReactNode,
  RefObject
} from "react";
import { useLayoutEffect } from "react";
import { useDismissable } from "../../ui/accessibility/use-dismissable.js";
import {
  ModalDivider,
  MODAL_BACKDROP,
  modalPanelStyle,
  WINDOW_BACKDROP_ATTRIBUTE
} from "../../ui/primitives/Dialog.js";
import {
  controlSizes,
  layers,
  motion,
  opacity,
  paletteFor,
  radii,
  sizeStyle,
  typeScale,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";

export interface PaletteCardProps {
  mode: ThemeMode;
  panelRef: RefObject<HTMLDivElement | null>;
  inputRef: RefObject<HTMLInputElement | null>;
  label: string;
  onClose: () => void;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  children: ReactNode;
}

/**
 * Traps focus in the panel from the first commit. The opener (menu item,
 * shortcut, click) may hand focus back once after the commit; the field takes
 * it again on the first frame.
 */
function useAutofocusTrap(
  panelRef: RefObject<HTMLElement | null>,
  inputRef: RefObject<HTMLInputElement | null>,
  onEscape: () => void
): void {
  useDismissable(panelRef, { onEscape, trapFocus: true, initialFocus: () => inputRef.current });
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const frame = requestAnimationFrame(() => {
      if (!panel?.contains(document.activeElement)) inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [panelRef, inputRef]);
}

export function PaletteCard(props: PaletteCardProps): JSX.Element {
  const { mode, panelRef, inputRef, label, onClose, onKeyDown, children } = props;
  useAutofocusTrap(panelRef, inputRef, onClose);
  return (
    <div
      {...{ [WINDOW_BACKDROP_ATTRIBUTE]: "" }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: layers.modal,
        display: "flex",
        justifyContent: "center",
        alignItems: "flex-start",
        paddingTop: "12vh",
        ...MODAL_BACKDROP
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="cx-pop-in"
        style={{
          ...modalPanelStyle(mode),
          width: "min(640px, calc(100vw - 32px))",
          maxHeight: "72vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden"
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** The field row: leading glyph slot, the borderless input and an optional trailing slot (the busy spinner). */
export function PaletteField(props: {
  mode: ThemeMode;
  glyph: ReactNode;
  children: ReactNode;
  /** Sits after the field; the row keeps its height with or without it. */
  trailing?: ReactNode;
  /** The taller row of the search palette. */
  tall?: boolean;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        height: controlSizes.textFieldHeight + (props.tall ? 20 : 16),
        padding: "0 16px",
        flexShrink: 0
      }}
    >
      <span aria-hidden="true" style={{ display: "inline-flex", color: palette.inkMuted }}>
        {props.glyph}
      </span>
      {props.children}
      {props.trailing === undefined ? null : (
        <span aria-hidden="true" style={{ display: "inline-flex", width: 16, flexShrink: 0 }}>
          {props.trailing}
        </span>
      )}
    </div>
  );
}

/** The palette's borderless combobox field. */
export function PaletteInput(
  props: { mode: ThemeMode; inputRef: RefObject<HTMLInputElement | null> } & Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "style" | "type" | "role"
  >
): JSX.Element {
  const { mode, inputRef, ...rest } = props;
  return (
    <input
      {...rest}
      ref={inputRef}
      type="text"
      role="combobox"
      aria-expanded="true"
      aria-autocomplete="list"
      style={{
        flex: 1,
        minWidth: 0,
        height: controlSizes.textFieldHeight,
        padding: 0,
        border: "none",
        background: "transparent",
        color: paletteFor(mode).ink,
        fontSize: typeScale.chatBase,
        fontFamily: "inherit"
      }}
    />
  );
}

export function PaletteGroupHeader(props: {
  mode: ThemeMode;
  first: boolean;
  /** The group's jump key, at the trailing edge. */
  trailing?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  return (
    <div
      role="presentation"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        padding: props.first ? "4px 10px 6px" : "12px 10px 6px",
        ...sizeStyle("caption", "semibold"),
        color: paletteFor(props.mode).inkMuted
      }}
    >
      {props.children}
      {props.trailing}
    </div>
  );
}

export function PaletteList(props: {
  listRef: RefObject<HTMLDivElement | null>;
  id: string;
  label: string;
  /** The list on screen is the last answer while a newer one is on its way. */
  dimmed?: boolean;
  children: ReactNode;
}): JSX.Element {
  return (
    <div
      ref={props.listRef}
      id={props.id}
      role="listbox"
      aria-label={props.label}
      aria-busy={props.dimmed || undefined}
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: "auto",
        padding: 8,
        opacity: props.dimmed ? opacity.dimmed : 1,
        transition: `opacity ${motion.quick}`
      }}
    >
      {props.children}
    </div>
  );
}

export function PaletteMessage(props: { mode: ThemeMode; children: ReactNode }): JSX.Element {
  return (
    <div
      role="status"
      style={{
        padding: "16px 12px",
        ...sizeStyle("bodySmall"),
        color: paletteFor(props.mode).inkMuted,
        textAlign: "center"
      }}
    >
      {props.children}
    </div>
  );
}

export interface PaletteRowFrameProps {
  mode: ThemeMode;
  id: string;
  index: number;
  selected: boolean;
  title?: string;
  /** The accessible name when the row's text alone does not read as one. */
  label?: string;
  onHover: () => void;
  onClick: (event: MouseEvent) => void;
  children: ReactNode;
}

export function PaletteRowFrame(props: PaletteRowFrameProps): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <div
      id={props.id}
      role="option"
      aria-selected={props.selected}
      aria-label={props.label}
      data-index={props.index}
      title={props.title}
      onMouseMove={props.onHover}
      onMouseDown={(event) => event.preventDefault()}
      onClick={props.onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        minHeight: controlSizes.row + 8,
        padding: "6px 10px",
        boxSizing: "border-box",
        borderRadius: radii.control,
        cursor: "default",
        background: props.selected ? withAlpha(palette.accent, 0.12) : "transparent"
      }}
    >
      {props.children}
    </div>
  );
}

export function PaletteFooter(props: { mode: ThemeMode; hints: readonly string[] }): JSX.Element {
  return (
    <>
      <ModalDivider mode={props.mode} />
      <div
        aria-hidden="true"
        style={{
          display: "flex",
          gap: 16,
          padding: "8px 16px",
          ...sizeStyle("caption"),
          color: paletteFor(props.mode).inkMuted,
          flexShrink: 0
        }}
      >
        {props.hints.map((hint) => (
          <span key={hint}>{hint}</span>
        ))}
      </div>
    </>
  );
}
