/**
 * The palette's result list (presentational): the failure block, the empty
 * line or the no-results block, else the rows under their group headers (each
 * with its jump key). Which row is highlighted is the palette's one state.
 */

import { Fragment, type JSX } from "react";
import { shortcutLabel } from "../../application/app-menu-model.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { uiText } from "../../i18n/ui-text.js";
import { Keycap } from "../../ui/primitives/Keycap.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { PaletteGroupHeader, PaletteMessage } from "./PaletteCard.js";
import type { SearchHit, SearchScope } from "./search-palette-model.js";
import { groupTitle, rowGroup, type PaletteRow, type SearchGroup } from "./search-palette-rows.js";
import { SearchRow } from "./SearchPaletteRow.js";
import { NoResults, SearchError } from "./SearchPaletteStates.js";

/** The group's jump key, as a faint keycap in its header. */
const JUMP_DIGIT: Readonly<Partial<Record<SearchGroup, string>>> = {
  chats: "1",
  projects: "2",
  artifacts: "3"
};

export interface SearchResultsProps {
  mode: ThemeMode;
  rows: readonly PaletteRow[];
  query: string;
  scope: SearchScope;
  /** The "In files" tab: it lists nothing before a query. */
  inFiles?: boolean;
  workspaceLabel: string | null;
  platform: DesktopPlatform;
  /** The failure's text; null when the last search went through. */
  error: string | null;
  /** No search is running: what is on screen is the answer. */
  settled: boolean;
  selected: number;
  rowId: (index: number) => string;
  onSelect: (index: number) => void;
  onChoose: (row: PaletteRow) => void;
  onRestore: (hit: SearchHit) => void;
  onRetry: () => void;
  /** The way out of a narrowed scope; null when "everywhere" is not on offer. */
  onSearchEverywhere: (() => void) | null;
}

function emptyText(scope: SearchScope, inFiles: boolean): string {
  if (inFiles) return uiText("nav.search.emptyInFiles");
  return uiText(scope === "archived" ? "archive.emptyTitle" : "nav.search.empty");
}

export function SearchResults(props: SearchResultsProps): JSX.Element {
  const { mode, rows, query, scope, platform, error, settled } = props;
  const matched = rows.some((row) => row.group !== "ask");
  if (error) {
    return (
      <SearchError
        mode={mode}
        message={error === uiText("nav.search.unavailable") ? null : error}
        onRetry={props.onRetry}
      />
    );
  }
  return (
    <>
      {settled && !matched && !query ? (
        <PaletteMessage mode={mode}>{emptyText(scope, props.inFiles === true)}</PaletteMessage>
      ) : null}
      {settled && !matched && query ? (
        <NoResults
          mode={mode}
          query={query}
          narrowed={scope === "all" ? null : scope}
          workspaceLabel={props.workspaceLabel}
          onSearchEverywhere={props.onSearchEverywhere}
        />
      ) : null}
      {rows.map((row, index) => {
        const group = rowGroup(row);
        const previous = rows[index - 1];
        const title =
          index === 0 || (previous && rowGroup(previous) !== group)
            ? groupTitle(group, query === "")
            : null;
        const digit = JUMP_DIGIT[group];
        return (
          <Fragment key={row.key}>
            {title ? (
              <PaletteGroupHeader
                mode={mode}
                first={index === 0}
                trailing={
                  digit ? (
                    <Keycap mode={mode} decorative faint>
                      {shortcutLabel({ key: digit, mods: ["mod"] }, platform)}
                    </Keycap>
                  ) : undefined
                }
              >
                {title}
              </PaletteGroupHeader>
            ) : null}
            <SearchRow
              mode={mode}
              row={row}
              scope={scope}
              id={props.rowId(index)}
              index={index}
              selected={index === props.selected}
              onHover={() => props.onSelect(index)}
              onChoose={() => props.onChoose(row)}
              onRestore={props.onRestore}
            />
          </Fragment>
        );
      })}
    </>
  );
}
