/**
 * ⌘K search palette (presentational): the field with its busy spinner, one
 * filter row (kind tabs with totals, scope segments) and grouped results —
 * Commands (when the query names one), Chats, Projects, Files, Automations,
 * Settings and the "Ask Mokun" row — on the shared palette card
 * (`PaletteCard.tsx`). Focus stays in the field: ↑/↓/PageUp/PageDown move the
 * highlight, Return opens, Mod+Return restores an archived chat or runs an
 * automation, Mod+Backspace archives a live chat (the Undo line stays under
 * the list), Tab / Shift-Tab cycle the scope, Mod+1…3 jump to Chats /
 * Projects / Files, Escape or the scrim closes; hover moves the same
 * highlight. Rows come laid out from `search-palette-rows.ts`; IO lives in
 * `app/use-search-palette.tsx`.
 */

import { useEffect, useId, useRef, useState, type JSX, type KeyboardEvent } from "react";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import type { AgentView } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ModalDivider } from "../../ui/primitives/Dialog.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { iconSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { moveSelection } from "../editor/quick-open.js";
import { ArchiveUndoLine, type ArchiveUndo } from "../sessions/ArchiveUndoLine.js";
import {
  canArchive,
  canRestore,
  cycleScope,
  isArchiveKey,
  type SearchHit,
  type SearchKind,
  type SearchScope
} from "./search-palette-model.js";
import { GROUP_JUMP_KEYS, firstRowOf, rowHit, type PaletteRow } from "./search-palette-rows.js";
import type { TabCount } from "./search-palette-totals.js";
import { PaletteCard, PaletteField, PaletteInput, PaletteList } from "./PaletteCard.js";
import { scopeControlShown } from "./search-palette-inventory.js";
import { SearchFilters } from "./SearchPaletteFilters.js";
import { SearchFooter, type FooterSlot } from "./SearchPaletteFooter.js";
import { SearchResults } from "./SearchPaletteResults.js";

export interface SearchPaletteProps {
  mode: ThemeMode;
  query: string;
  onQueryChange: (query: string) => void;
  rows: PaletteRow[];
  searching: boolean;
  error: string | null;
  /** The scopes on offer; the workspace segment carries `workspaceLabel`. */
  scopes: readonly SearchScope[];
  /** The kind tabs on offer; empty hides the row. */
  kinds: readonly SearchKind[];
  scope: SearchScope;
  workspaceLabel: string | null;
  onScopeChange: (scope: SearchScope) => void;
  kind: SearchKind;
  onKindChange: (kind: SearchKind) => void;
  /** The kind tabs' totals; empty while unknown. */
  counts: Partial<Record<SearchHit["kind"], TabCount>>;
  onChoose: (row: PaletteRow) => void;
  /** Restores an archived chat hit. */
  onRestore: (hit: SearchHit) => void;
  /** Archives a live chat hit; the palette stays open. */
  onArchive: (hit: SearchHit) => void;
  /** Runs an automation (Mod+Return) and shows its chat. */
  onRun: (agent: AgentView) => void;
  /** Asks again after an error. */
  onRetry: () => void;
  /** The chat just archived from here, with its Undo line. */
  undo: ArchiveUndo | null;
  onUndo: () => void;
  onUndoExpire: () => void;
  platform: DesktopPlatform;
  onClose: () => void;
}

const NAV_KEYS = ["ArrowDown", "ArrowUp", "PageDown", "PageUp"];

function footerSlot(row: PaletteRow | undefined): FooterSlot {
  const hit = rowHit(row);
  if (hit && canArchive(hit)) return "archive";
  return row?.group === "automations" ? "run" : null;
}

/** What Mod+Return does on the highlighted row, if anything. */
function runModified(row: PaletteRow, props: SearchPaletteProps): boolean {
  if (row.group === "automations") {
    props.onRun(row.agent);
    return true;
  }
  const hit = rowHit(row);
  if (hit && canRestore(hit)) {
    props.onRestore(hit);
    return true;
  }
  return false;
}

/** The field's keys: Return / Mod+Return, Mod+Backspace, the Mod+1…3 group jumps and the arrows. */
function handleFieldKey(
  event: KeyboardEvent<HTMLInputElement>,
  props: SearchPaletteProps,
  selected: number,
  setSelected: (index: number) => void
): void {
  const { rows, platform } = props;
  const current = rows[selected];
  const hit = rowHit(current);
  if (event.key === "Enter") {
    if (!current) return;
    event.preventDefault();
    if (event.metaKey || event.ctrlKey) runModified(current, props);
    else props.onChoose(current);
    return;
  }
  if (isArchiveKey(event, platform) && hit && canArchive(hit)) {
    event.preventDefault();
    props.onArchive(hit);
    return;
  }
  const group = GROUP_JUMP_KEYS[event.key];
  if (group && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    const index = firstRowOf(rows, group);
    if (index >= 0) setSelected(index);
    return;
  }
  // Home/End keep moving the caret inside the field.
  if (NAV_KEYS.includes(event.key)) {
    event.preventDefault();
    setSelected(moveSelection(selected, rows.length, event.key));
  }
}

function fieldPlaceholder(kind: SearchKind, scope: SearchScope): string {
  if (kind === "lines") return uiText("textSearch.prompt");
  return uiText(scope === "archived" ? "nav.search.placeholderArchive" : "nav.search.placeholder");
}

export function SearchPalette(props: SearchPaletteProps): JSX.Element {
  const { mode, query, rows, searching, error, scope, scopes, platform } = props;
  const listId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [selected, setSelected] = useState(0);

  useEffect(() => setSelected(0), [rows]);
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${selected}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);

  const rowId = (index: number): string => `${listId}-row-${index}`;
  const trimmed = query.trim();
  const current = rows[selected];
  const refocus = (action: () => void) => () => {
    action();
    inputRef.current?.focus();
  };

  return (
    <PaletteCard
      mode={mode}
      panelRef={panelRef}
      inputRef={inputRef}
      label={uiText("nav.search.open")}
      onClose={props.onClose}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        event.preventDefault();
        if (!scopeControlShown(scopes)) return;
        props.onScopeChange(cycleScope(scope, scopes, event.shiftKey ? -1 : 1));
        inputRef.current?.focus();
      }}
    >
      <PaletteField
        mode={mode}
        tall
        glyph={<PhosphorGlyph id="magnifying-glass" size={iconSizes.toolbar} />}
        trailing={searching ? <Spinner size="small" tone="muted" /> : null}
      >
        <PaletteInput
          mode={mode}
          inputRef={inputRef}
          aria-label={uiText("nav.search.label")}
          aria-controls={listId}
          aria-activedescendant={current ? rowId(selected) : undefined}
          placeholder={fieldPlaceholder(props.kind, scope)}
          value={query}
          onChange={(event) => props.onQueryChange(event.target.value)}
          onKeyDown={(event) => handleFieldKey(event, props, selected, setSelected)}
        />
      </PaletteField>
      <SearchFilters
        mode={mode}
        scopes={scopes}
        kinds={props.kinds}
        scope={scope}
        workspaceLabel={props.workspaceLabel}
        onScopeChange={props.onScopeChange}
        kind={props.kind}
        onKindChange={props.onKindChange}
        counts={props.counts}
      />
      <ModalDivider mode={mode} />
      <PaletteList
        listRef={listRef}
        id={listId}
        label={uiText("nav.search.results")}
        dimmed={searching && rows.length > 0}
      >
        <SearchResults
          mode={mode}
          rows={rows}
          query={trimmed}
          scope={scope}
          inFiles={props.kind === "lines"}
          workspaceLabel={props.workspaceLabel}
          platform={platform}
          error={error}
          settled={!searching}
          selected={selected}
          rowId={rowId}
          onSelect={(index) => index !== selected && setSelected(index)}
          onChoose={props.onChoose}
          onRestore={props.onRestore}
          onRetry={refocus(props.onRetry)}
          onSearchEverywhere={
            scopes.includes("all") ? refocus(() => props.onScopeChange("all")) : null
          }
        />
      </PaletteList>
      {props.undo ? (
        <div style={{ paddingTop: 8, flexShrink: 0 }}>
          <ArchiveUndoLine
            mode={mode}
            undo={props.undo}
            onUndo={props.onUndo}
            onExpire={props.onUndoExpire}
          />
        </div>
      ) : null}
      <SearchFooter
        mode={mode}
        platform={platform}
        slot={footerSlot(current)}
        scopeSwitch={scopeControlShown(scopes)}
      />
    </PaletteCard>
  );
}
