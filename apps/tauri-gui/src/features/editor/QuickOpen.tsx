/**
 * Quick Open (Mod+P) — "Go to File": runtime fuzzy search
 * (`searchWorkspaceFiles`, debounced), rows with the highlighted file name and
 * a dim folder, the recently opened list for an empty query,
 * ↑/↓/PageUp/PageDown, Enter opens as a preview tab, Mod+Enter opens
 * pinned, Escape closes. Its own engine on the ⌘K palette's card
 * (`features/search/PaletteCard.tsx`).
 */

import { useEffect, useRef, useState, type JSX } from "react";
import { keyCapLabel } from "../../application/app-menu-model.js";
import { uiText } from "../../i18n/ui-text.js";
import { useUiPlatform } from "../../ui/ui-platform.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  sizeStyle,
  weights,
  type ThemeMode,
  type ThemePalette
} from "../../ui/theme/tokens.js";
import type { HighlightRun } from "../../domain/fuzzy-highlight.js";
import {
  PaletteCard,
  PaletteField,
  PaletteFooter,
  PaletteGroupHeader,
  PaletteList,
  PaletteMessage,
  PaletteRowFrame,
  PaletteInput
} from "../search/PaletteCard.js";
import { explorerFileGlyph } from "../inspector/explorer-model.js";
import {
  moveSelection,
  parseQuickOpenQuery,
  quickOpenRow,
  type QuickOpenRow
} from "./quick-open.js";

export interface QuickOpenProps {
  mode: ThemeMode;
  search: (query: string, limit: number) => Promise<Array<{ path: string; positions: number[] }>>;
  recent: readonly string[];
  /** `line` is set when the query named one (`name:123`). */
  onOpen: (path: string, pinned: boolean, line?: number) => void;
  onClose: () => void;
}

const SEARCH_DEBOUNCE_MS = 60;
const RESULT_LIMIT = 60;

function Runs({ runs, accent }: { runs: HighlightRun[]; accent: string }): JSX.Element {
  return (
    <>
      {runs.map((run, index) =>
        run.match ? (
          <mark
            key={index}
            style={{
              background: "transparent",
              color: accent,
              fontWeight: weights.bold,
              padding: 0
            }}
          >
            {run.text}
          </mark>
        ) : (
          <span key={index}>{run.text}</span>
        )
      )}
    </>
  );
}

function RowLabel({
  row,
  palette,
  line
}: {
  row: QuickOpenRow;
  palette: ThemePalette;
  /** The line the query jumps to, shown on the selected row. */
  line: number | null;
}): JSX.Element {
  return (
    <>
      <span aria-hidden="true" style={{ color: palette.inkMuted, display: "inline-flex" }}>
        <PhosphorGlyph id={explorerFileGlyph(row.path)} size={iconSizes.control} />
      </span>
      <span style={{ ...sizeStyle("bodySmall"), color: palette.ink, whiteSpace: "nowrap" }}>
        <Runs runs={row.name} accent={palette.accent} />
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          ...sizeStyle("caption"),
          fontFamily: fontStacks.chrome,
          color: palette.inkMuted,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis"
        }}
      >
        <Runs runs={row.dir} accent={palette.accent} />
      </span>
      {line !== null ? (
        <span style={{ ...sizeStyle("caption", "semibold"), color: palette.accent, flexShrink: 0 }}>
          {uiText("editor.quickOpen.line", { line })}
        </span>
      ) : null}
    </>
  );
}

export function QuickOpen({ mode, search, recent, onOpen, onClose }: QuickOpenProps): JSX.Element {
  const platform = useUiPlatform();
  const palette = paletteFor(mode);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<QuickOpenRow[]>(() => recent.map((path) => quickOpenRow(path)));
  const [status, setStatus] = useState<"idle" | "searching" | "error">("idle");
  const [selected, setSelected] = useState(0);
  const { term: trimmed, line } = parseQuickOpenQuery(query);

  useEffect(() => {
    if (trimmed.length === 0) {
      setRows(recent.map((path) => quickOpenRow(path)));
      setStatus("idle");
      setSelected(0);
      return;
    }
    let cancelled = false;
    setStatus("searching");
    const timer = window.setTimeout(() => {
      search(trimmed, RESULT_LIMIT).then(
        (hits) => {
          if (cancelled) return;
          setRows(hits.map((hit) => quickOpenRow(hit.path, hit.positions)));
          setSelected(0);
          setStatus("idle");
        },
        () => {
          if (cancelled) return;
          setRows([]);
          setStatus("error");
        }
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmed, search, recent]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${selected}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);

  const choose = (index: number, pinned: boolean): void => {
    const row = rows[index];
    if (!row) return;
    onClose();
    onOpen(row.path, pinned, line ?? undefined);
  };

  const listId = "quick-open-results";
  const heading =
    trimmed.length === 0 ? (rows.length > 0 ? uiText("editor.quickOpen.recent") : null) : null;
  const message =
    status === "error"
      ? uiText("editor.quickOpen.unavailable")
      : trimmed.length > 0 && status === "idle" && rows.length === 0
        ? uiText("editor.quickOpen.noMatch")
        : trimmed.length === 0 && rows.length === 0
          ? uiText("editor.quickOpen.hint")
          : null;

  return (
    <PaletteCard
      mode={mode}
      panelRef={panelRef}
      inputRef={inputRef}
      label={uiText("editor.quickOpen.title")}
      onClose={onClose}
    >
      <PaletteField
        mode={mode}
        glyph={<PhosphorGlyph id="magnifying-glass" size={iconSizes.toolbar} />}
      >
        <PaletteInput
          mode={mode}
          inputRef={inputRef}
          aria-label={uiText("editor.quickOpen.search")}
          aria-controls={listId}
          aria-activedescendant={rows[selected] ? `quick-open-${selected}` : undefined}
          placeholder={uiText("editor.quickOpen.search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              choose(selected, event.metaKey || event.ctrlKey);
              return;
            }
            // Home/End keep moving the caret inside the field.
            if (["ArrowDown", "ArrowUp", "PageDown", "PageUp"].includes(event.key)) {
              event.preventDefault();
              setSelected(moveSelection(selected, rows.length, event.key));
            }
          }}
        />
      </PaletteField>
      <PaletteList listRef={listRef} id={listId} label={uiText("editor.quickOpen.results")}>
        {message ? <PaletteMessage mode={mode}>{message}</PaletteMessage> : null}
        {heading ? (
          <PaletteGroupHeader mode={mode} first>
            {heading}
          </PaletteGroupHeader>
        ) : null}
        {rows.map((row, index) => (
          <PaletteRowFrame
            key={row.path}
            mode={mode}
            id={`quick-open-${index}`}
            index={index}
            selected={index === selected}
            title={row.path}
            onHover={() => setSelected(index)}
            onClick={(event) => choose(index, event.metaKey || event.ctrlKey)}
          >
            <RowLabel row={row} palette={palette} line={index === selected ? line : null} />
          </PaletteRowFrame>
        ))}
      </PaletteList>
      <PaletteFooter
        mode={mode}
        hints={[
          uiText("nav.search.hintNavigate"),
          uiText("nav.search.hintOpen", { enter: keyCapLabel("enter", platform) })
        ]}
      />
    </PaletteCard>
  );
}
