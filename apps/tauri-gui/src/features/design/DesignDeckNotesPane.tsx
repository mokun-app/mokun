/**
 * The speaker-notes pane under a deck page's canvas, PowerPoint-style: a
 * hairline and a drag handle on top (the height persists, clamped to the
 * column), then the shown slide's notes as a plain multi-line field. It
 * saves through its owner (`use-design-deck-notes-edit.ts`); while the page
 * cannot be edited the field is read-only.
 */

import { useRef, useState, type JSX, type KeyboardEvent, type PointerEvent } from "react";
import {
  clampNotesHeight,
  dragNotesHeight,
  notesMaximumHeight,
  readNotesHeight,
  writeNotesHeight
} from "../../domain/design-deck-notes-pane.js";
import { uiText } from "../../i18n/ui-text.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { TextArea } from "../../ui/primitives/TextField.js";
import { paletteFor, radii, sizeStyle, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";

/**
 * Height of the drag handle row.
 * @provenance design
 */
const HANDLE_HEIGHT = 10;
/**
 * Pixels one arrow key moves the pane.
 * @provenance design
 */
const KEYBOARD_STEP = 16;

export interface DesignDeckNotesPaneProps {
  mode: ThemeMode;
  /** One-based number of the shown slide. */
  number: number;
  text: string;
  onChange: (text: string) => void;
  /** The field lost focus: save what is typed. */
  onBlur: () => void;
  readOnly: boolean;
}

export function DesignDeckNotesPane(props: DesignDeckNotesPaneProps): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [stored, setStored] = useState(readNotesHeight);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const drag = useRef<{ y: number; from: number; maximum: number; pointerId: number } | null>(null);
  const columnHeight = (): number => rootRef.current?.parentElement?.clientHeight ?? 0;
  // Before the column is measured the stored height stands.
  const maximumNow = (): number => {
    const column = columnHeight();
    return column > 0 ? notesMaximumHeight(column) : Number.POSITIVE_INFINITY;
  };
  const height = dragHeight ?? clampNotesHeight(stored, maximumNow());

  const commit = (next: number): void => {
    setStored(next);
    writeNotesHeight(next);
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = {
      y: event.clientY,
      from: height,
      maximum: maximumNow(),
      pointerId: event.pointerId
    };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const start = drag.current;
    if (!start || start.pointerId !== event.pointerId) return;
    setDragHeight(dragNotesHeight(start.from, event.clientY - start.y, start.maximum));
  };
  const endDrag = (event: PointerEvent<HTMLDivElement>): void => {
    const start = drag.current;
    if (!start || start.pointerId !== event.pointerId) return;
    drag.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (dragHeight !== null) commit(dragHeight);
    setDragHeight(null);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const delta =
      event.key === "ArrowUp" ? KEYBOARD_STEP : event.key === "ArrowDown" ? -KEYBOARD_STEP : 0;
    if (delta === 0) return;
    event.preventDefault();
    commit(clampNotesHeight(height + delta, maximumNow()));
  };

  return (
    <div
      ref={rootRef}
      role="region"
      aria-label={uiText("designNotes.label")}
      style={{
        height,
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        boxSizing: "border-box"
      }}
    >
      <Divider mode={mode} strength="section" />
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={uiText("designNotes.resize")}
        aria-valuenow={Math.round(height)}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
        style={{
          height: HANDLE_HEIGHT,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "ns-resize",
          touchAction: "none"
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 32,
            height: 3,
            borderRadius: radii.tick,
            background: withAlpha(palette.borderSoft, dragHeight !== null ? 0.95 : 0.75)
          }}
        />
      </div>
      <TextArea
        mode={mode}
        fluid
        value={props.text}
        readOnly={props.readOnly}
        placeholder={uiText("designNotes.placeholder")}
        aria-label={uiText("designNotes.field", { number: props.number })}
        onChange={(event) => props.onChange(event.target.value)}
        onBlur={props.onBlur}
        style={{
          flex: 1,
          minHeight: 0,
          resize: "none",
          border: "none",
          borderRadius: 0,
          background: "transparent",
          color: palette.ink,
          padding: "2px 12px 8px",
          lineHeight: 1.45,
          ...sizeStyle("label")
        }}
      />
    </div>
  );
}
