/**
 * Continue in Code — the target picker: a small dialog that asks which code project builds the design. The
 * recent code folders (the open one first, checked), then "Choose Folder…"
 * for any other or a new one. Choosing a row is the confirm; while the
 * runtime prepares the hand-off the rows rest and the line says so; a
 * refusal stays inline (C5) and the dialog stays open. Rows and their look
 * are the workspace switcher's (P5). Arrow keys move, Return chooses, Esc
 * cancels.
 */

import { useEffect, useRef, type JSX, type KeyboardEvent } from "react";
import type { HandoffTargetRow } from "../../application/design-handoff-targets.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { paletteFor, type ThemeMode, sizeStyle, roleStyle } from "../../ui/theme/tokens.js";
import { PickerRow } from "../shell/PickerRow.js";
import { IdentityRow, PopoverDivider, SectionLabel } from "../shell/WorkspaceSwitcherPopovers.js";
import { uiText } from "../../i18n/ui-text.js";

export const HANDOFF_PICKER_COPY = {
  title: uiText("design.handoff.title"),
  intro: uiText("design.handoff.intro"),
  empty: uiText("design.handoff.empty"),
  chooseFolder: uiText("design.handoff.chooseFolder"),
  chooseFolderDetail: uiText("design.handoff.chooseFolderDetail"),
  loading: uiText("design.handoff.loading")
} as const;

export interface DesignHandoffPickerProps {
  mode: ThemeMode;
  /** Null while the recents load. */
  rows: HandoffTargetRow[] | null;
  /** The folder being prepared ("…in <name>"), null when idle. */
  busyName: string | null;
  error: string | null;
  /** The recents could not be read: no "none yet" line. */
  recentsFailed?: boolean;
  onChoose: (row: HandoffTargetRow) => void;
  onChooseFolder: () => void;
  onCancel: () => void;
}

/** Arrow keys walk the rows; Home / End jump. Return is the focused row's own click. */
function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  const keys: Record<string, number> = {
    ArrowDown: 1,
    ArrowUp: -1,
    Home: -Infinity,
    End: Infinity
  };
  const delta = keys[event.key];
  if (delta === undefined) return;
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
  );
  if (items.length === 0) return;
  event.preventDefault();
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  const next =
    delta === -Infinity
      ? 0
      : delta === Infinity
        ? items.length - 1
        : at < 0
          ? 0
          : (at + delta + items.length) % items.length;
  items[next]?.focus();
}

export function DesignHandoffPicker(props: DesignHandoffPickerProps): JSX.Element {
  const { mode, rows, busyName, error } = props;
  const palette = paletteFor(mode);
  const busy = busyName !== null;
  // The first row takes focus once the rows are there (arrow keys start there).
  const menuRef = useRef<HTMLDivElement | null>(null);
  const loaded = rows !== null;
  useEffect(() => {
    if (loaded) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [loaded]);
  const line = busy
    ? uiText("design.handoff.preparing", { name: busyName })
    : rows === null
      ? HANDOFF_PICKER_COPY.loading
      : HANDOFF_PICKER_COPY.intro;
  return (
    <Dialog
      mode={mode}
      title={HANDOFF_PICKER_COPY.title}
      glyph="terminal-window"
      onClose={props.onCancel}
      dismissible={!busy}
      width={420}
      footer={
        <Button mode={mode} variant="secondary" disabled={busy} onClick={props.onCancel}>
          {uiText("design.common.cancel")}
        </Button>
      }
    >
      <p
        aria-live="polite"
        style={{
          margin: "0 0 10px",
          ...roleStyle("bodySmall", "inherit"),
          color: palette.inkSecondary
        }}
      >
        {line}
      </p>
      <fieldset
        disabled={busy}
        style={{ border: 0, margin: 0, padding: 0, minWidth: 0, opacity: busy ? 0.6 : 1 }}
      >
        <div
          ref={menuRef}
          role="menu"
          aria-label={uiText("design.handoff.codeProjects")}
          onKeyDown={moveFocus}
          style={{ display: "flex", flexDirection: "column", gap: 2 }}
        >
          {rows && rows.length > 0 ? (
            <SectionLabel mode={mode} title={uiText("design.handoff.recent")} />
          ) : null}
          {rows?.map((row) => (
            <IdentityRow
              key={row.recentId}
              mode={mode}
              title={row.name}
              subtitle={
                row.current ? uiText("design.handoff.openNow", { path: row.path }) : row.path
              }
              active={row.current}
              instructionName={row.instructionFile}
              onSelect={() => props.onChoose(row)}
            />
          ))}
          {rows && rows.length === 0 && !props.recentsFailed ? (
            <p style={{ margin: "2px 8px 6px", ...sizeStyle("caption"), color: palette.inkMuted }}>
              {HANDOFF_PICKER_COPY.empty}
            </p>
          ) : null}
          {rows && rows.length > 0 ? <PopoverDivider mode={mode} /> : null}
          <PickerRow
            mode={mode}
            icon="folder-plus"
            title={HANDOFF_PICKER_COPY.chooseFolder}
            subtitle={HANDOFF_PICKER_COPY.chooseFolderDetail}
            onSelect={props.onChooseFolder}
          />
        </div>
      </fieldset>
      {error ? (
        <p
          role="alert"
          style={{
            margin: "10px 0 0",
            ...roleStyle("caption", "inherit"),
            color: palette.danger,
            overflowWrap: "anywhere"
          }}
        >
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}
