/**
 * Above the files list, one row: the search, the kind chips (All, then In project, Only in a chat, In
 * context while they hold a file, each with its count), the file type when the list holds more than one, and "Add files…".
 * Under the list a quiet row holds "Group by chat" and the entry to the recently-deleted store.
 */

import type { JSX } from "react";
import { formatLocale } from "../../domain/ui-locale.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Chip, chipStyle } from "../../ui/primitives/Chip.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { FilterField } from "../inspector/ChatOverviewFiles.js";
import {
  LIBRARY_CATEGORIES,
  projectFilesCounts,
  type LibraryEntry,
  type LibraryFilter,
  type ProjectFilesKind
} from "./library-model.js";

const KINDS: readonly ProjectFilesKind[] = ["all", "kept", "fromChats", "inContext"];

const FILTER_LABEL: Readonly<Record<LibraryFilter, string>> = {
  all: uiText("library.filterAllTypes"),
  ...Object.fromEntries(LIBRARY_CATEGORIES.map((category) => [category.id, category.label]))
} as Record<LibraryFilter, string>;

export interface LibraryFilterBarProps {
  mode: ThemeMode;
  entries: readonly LibraryEntry[];
  filters: readonly LibraryFilter[];
  filter: LibraryFilter;
  kind: ProjectFilesKind;
  query: string;
  showsDeleted: boolean;
  adding: boolean;
  /** The page already shows how many files there are (the project's Files tab). */
  allCountInTab?: boolean;
  onKind: (kind: ProjectFilesKind) => void;
  onFilter: (filter: LibraryFilter) => void;
  onQuery: (query: string) => void;
  onAddFiles?: (() => void) | undefined;
}

export function LibraryFilterBar(props: LibraryFilterBarProps): JSX.Element {
  const { mode } = props;
  const counts = projectFilesCounts(props.entries);
  const hidden = props.showsDeleted;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <div style={{ flex: "1 1 180px", minWidth: 160, maxWidth: 320 }}>
        <FilterField mode={mode} value={props.query} onChange={props.onQuery} />
      </div>
      <div
        role="radiogroup"
        aria-label={uiText("library.kindGroup")}
        style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
      >
        {KINDS.filter((id) => id === "all" || counts[id] > 0 || id === props.kind).map((id) => (
          <Chip
            key={id}
            mode={mode}
            radio
            size="compact"
            selected={!hidden && id === props.kind}
            disabled={hidden}
            onClick={() => props.onKind(id)}
          >
            {id === "all" && props.allCountInTab
              ? uiText("library.filterAll")
              : `${uiText(id === "all" ? "library.filterAll" : `library.kindChip.${id}`)} ${counts[id].toLocaleString(formatLocale)}`}
          </Chip>
        ))}
      </div>
      {props.filters.length > 2 ? (
        <PopupMenuButton<LibraryFilter>
          mode={mode}
          ariaLabel={uiText("library.fileType")}
          variant="plain"
          disabled={hidden}
          value={props.filter}
          options={props.filters.map((id) => ({ value: id, label: FILTER_LABEL[id] }))}
          onSelect={props.onFilter}
          trigger={
            <span style={chipStyle(mode, { size: "compact", selected: props.filter !== "all" })}>
              {FILTER_LABEL[props.filter]}
            </span>
          }
        />
      ) : null}
      <span style={{ flex: 1 }} />
      {props.onAddFiles ? (
        <Button
          mode={mode}
          size="compact"
          disabled={props.adding}
          title={uiText("library.addFilesHelp")}
          onClick={props.onAddFiles}
        >
          {uiText("library.addFiles")}
        </Button>
      ) : null}
    </div>
  );
}

/** Under the list: "Group by chat" and the recently-deleted store, as quiet text. */
export function LibraryQuietRow(props: {
  mode: ThemeMode;
  grouped: boolean;
  deletedCount: number;
  showsDeleted: boolean;
  onGrouped: (grouped: boolean) => void;
  onToggleDeleted: () => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const quiet = (active: boolean) =>
    ({
      all: "unset",
      cursor: "default",
      ...sizeStyle("caption", active ? "semibold" : "regular"),
      color: active ? palette.accent : palette.inkMuted
    }) as const;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
      <button
        type="button"
        aria-pressed={props.grouped}
        disabled={props.showsDeleted}
        style={quiet(props.grouped)}
        onClick={() => props.onGrouped(!props.grouped)}
      >
        {uiText("library.groupByChat")}
      </button>
      <span style={{ flex: 1 }} />
      {props.deletedCount > 0 ? (
        <button
          type="button"
          aria-pressed={props.showsDeleted}
          style={quiet(props.showsDeleted)}
          onClick={props.onToggleDeleted}
        >
          {uiText("library.recentlyDeleted", {
            formatted: props.deletedCount.toLocaleString(formatLocale)
          })}
        </button>
      ) : null}
    </div>
  );
}
