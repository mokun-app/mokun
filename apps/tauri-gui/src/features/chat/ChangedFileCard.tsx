/**
 * One changed file as a card (Swift `ChangedFileCard`): a header that folds it, the file's actions,
 * its diff while open — and the list the cards stand in.
 */

import { useEffect, useId, useRef, type JSX, type ReactNode } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  iconSizes,
  motion,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { splitChangedPath } from "./files-review-expansion.js";
import { ChangedPath, FileKindGlyph } from "./TurnFilesChangedParts.js";

export function ChangedFileCard({
  mode,
  path,
  open,
  undone = false,
  onToggle,
  actions,
  children
}: {
  mode: ThemeMode;
  path: string;
  open: boolean;
  /** An undone file has no diff left to show, so it offers no expansion. */
  undone?: boolean;
  onToggle: () => void;
  actions: ReactNode;
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  const panelId = useId();
  const expanded = open && !undone;
  return (
    <section
      data-path={path}
      style={{
        flexShrink: 0,
        borderRadius: radii.panel,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.8)}`,
        background: palette.panelBackground,
        overflow: "hidden"
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 12px 0 0" }}>
        <CardToggle
          mode={mode}
          path={path}
          panelId={panelId}
          expanded={expanded}
          disabled={undone}
          onToggle={onToggle}
        />
        {actions}
      </div>
      <div id={panelId} role="region" aria-label={splitChangedPath(path).name} hidden={!expanded}>
        {expanded ? <div style={{ padding: "0 12px 12px" }}>{children}</div> : null}
      </div>
    </section>
  );
}

function CardToggle({
  mode,
  path,
  panelId,
  expanded,
  disabled,
  onToggle
}: {
  mode: ThemeMode;
  path: string;
  panelId: string;
  expanded: boolean;
  disabled: boolean;
  onToggle: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      className="cx-hover-row"
      aria-expanded={expanded}
      aria-controls={panelId}
      disabled={disabled}
      onClick={onToggle}
      title={path}
      style={{
        flex: 1,
        minWidth: 0,
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: 12,
        textAlign: "start",
        cursor: "default"
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: "inline-flex",
          color: palette.inkMuted,
          transform: expanded ? "rotate(90deg)" : "none",
          transition: `transform ${motion.quick}`
        }}
      >
        <PhosphorGlyph id="caret-right" size={iconSizes.control} />
      </span>
      <FileKindGlyph mode={mode} path={path} />
      <span
        style={{
          minWidth: 0,
          display: "flex",
          alignItems: "baseline",
          gap: 8,
          textDecoration: disabled ? "line-through" : "none"
        }}
      >
        <ChangedPath mode={mode} path={path} muted={disabled} />
      </span>
    </button>
  );
}

/** The file to bring into view; a new nonce asks for the same one again. */
export interface CardFocus {
  path: string;
  nonce: number;
}

/** The cards' scrolling list; the asked-for file is brought to its top. */
export function ChangedFileList({
  focus,
  children
}: {
  focus: CardFocus | null;
  children: ReactNode;
}): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!focus) return;
    // After the frame: the diffs above settle their layout only once they know their width.
    const frame = requestAnimationFrame(() => {
      const cards = ref.current?.querySelectorAll<HTMLElement>("[data-path]") ?? [];
      const card = [...cards].find((element) => element.dataset.path === focus.path);
      card?.scrollIntoView?.({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [focus?.path, focus?.nonce]);
  return (
    <div
      ref={ref}
      className="cx-changes-review"
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: "auto",
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 8
      }}
    >
      {children}
    </div>
  );
}
