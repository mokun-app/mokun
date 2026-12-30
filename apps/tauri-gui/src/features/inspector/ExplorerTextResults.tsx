/**
 * The Folder panel's search in file contents (Swift `ExplorerTextResults`): the
 * matching lines grouped by file; a click opens the file at the line.
 */

import { useEffect, useState, type JSX } from "react";
import { highlightRuns } from "../../domain/fuzzy-highlight.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { basename, parentPath } from "../../domain/workspace-path.js";
import type {
  TextMatchFile,
  TextMatchLine,
  WorkspaceTextMatches
} from "../../domain/workspace-text-search.js";
import { uiText } from "../../i18n/ui-text.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import {
  controlSizes,
  fontStacks,
  paletteFor,
  radii,
  sizeStyle,
  weights,
  type ThemeMode
} from "../../ui/theme/tokens.js";

export type SearchText = (query: string) => Promise<WorkspaceTextMatches>;

/** What the search field looks through. */
export type ExplorerSearchScope = "names" | "contents";

/** A pause in typing: a search reads every file of the project. @provenance design */
const SEARCH_PAUSE_MS = 250;

export function ExplorerSearchScopePicker({
  mode,
  scope,
  onChange
}: {
  mode: ThemeMode;
  scope: ExplorerSearchScope;
  onChange: (scope: ExplorerSearchScope) => void;
}): JSX.Element {
  const segment = (value: ExplorerSearchScope) => ({
    value,
    label: uiText(`textSearch.${value}`),
    title: uiText(`textSearch.${value}`)
  });
  return (
    <div style={{ padding: "0 14px 10px" }}>
      <SegmentedControl
        mode={mode}
        label={uiText("textSearch.scope")}
        segments={[segment("names"), segment("contents")]}
        value={scope}
        onChange={onChange}
        fill
      />
    </div>
  );
}

type Found = WorkspaceTextMatches | { error: string };

/** The last answer stays on screen while the next one is on its way; null before the first. */
export function useWorkspaceTextSearch(
  query: string,
  searchText: SearchText | undefined,
  revision: number
): Found | null {
  const [found, setFound] = useState<Found | null>(null);
  useEffect(() => {
    if (query === "" || !searchText) {
      setFound(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchText(query)
        .catch((error: unknown) => ({ error: unknownErrorMessage(error) }))
        .then((next) => {
          if (!cancelled) setFound(next);
        });
    }, SEARCH_PAUSE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, searchText, revision]);
  return found;
}

function summary({ files, matchCount: count, truncated }: WorkspaceTextMatches): string {
  const inFiles = uiText("textSearch.files", { count: files.length });
  return uiText(truncated ? "textSearch.firstMatches" : "textSearch.matches", {
    count,
    files: inFiles
  });
}

export function ExplorerTextResults({
  mode,
  found,
  onOpen
}: {
  mode: ThemeMode;
  found: Found | null;
  onOpen: (path: string, line: number) => void;
}): JSX.Element {
  if (found === null) {
    return (
      <EmptyState mode={mode} glyph="circle-notch" title={uiText("inspector.explorer.searching")} />
    );
  }
  if ("error" in found) {
    return (
      <EmptyState
        mode={mode}
        glyph="warning"
        title={uiText("textSearch.failed")}
        text={found.error}
      />
    );
  }
  if (found.files.length === 0) {
    return (
      <EmptyState
        mode={mode}
        glyph="magnifying-glass"
        title={uiText("inspector.explorer.noMatches")}
        text={uiText("textSearch.noMatchesHint")}
      />
    );
  }
  return (
    <div
      role="region"
      aria-label={uiText("textSearch.results")}
      style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: 8 }}
    >
      <p
        role="status"
        style={{
          margin: 0,
          padding: "2px 8px 6px",
          ...sizeStyle("caption", "medium"),
          color: paletteFor(mode).inkMuted
        }}
      >
        {summary(found)}
      </p>
      {found.files.map((file) => (
        <FileMatches key={file.path} mode={mode} file={file} onOpen={onOpen} />
      ))}
    </div>
  );
}

const CLIPPED = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

function FileMatches({
  mode,
  file,
  onOpen
}: {
  mode: ThemeMode;
  file: TextMatchFile;
  onOpen: (path: string, line: number) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const name = basename(file.path);
  return (
    <section aria-label={file.path}>
      <h3
        title={file.path}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          margin: 0,
          padding: "0 8px",
          minHeight: controlSizes.compactIcon,
          ...sizeStyle("bodySmall", "medium"),
          color: palette.ink
        }}
      >
        <span style={{ ...CLIPPED, flexShrink: 0, maxWidth: "70%" }}>{name}</span>
        <span
          style={{
            ...CLIPPED,
            flex: 1,
            ...sizeStyle("caption", "regular"),
            color: palette.inkMuted
          }}
        >
          {parentPath(file.path)}
        </span>
        <span style={{ ...sizeStyle("badge", "semibold"), color: palette.inkMuted }}>
          {file.matches.length}
        </span>
      </h3>
      {file.matches.map((match) => (
        <MatchRow
          key={match.line}
          mode={mode}
          name={name}
          match={match}
          onOpen={() => onOpen(file.path, match.line)}
        />
      ))}
    </section>
  );
}

function MatchRow({
  mode,
  name,
  match,
  onOpen
}: {
  mode: ThemeMode;
  name: string;
  match: TextMatchLine;
  onOpen: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const { line, text, positions } = match;
  return (
    <button
      type="button"
      className="cx-chrome-btn"
      aria-label={uiText("textSearch.match", { name, line, text })}
      title={text}
      onClick={onOpen}
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: 8,
        width: "100%",
        minHeight: controlSizes.compactIcon,
        padding: "0 8px",
        borderRadius: radii.segment,
        fontFamily: fontStacks.mono,
        ...sizeStyle("monoCaption"),
        color: palette.inkSecondary,
        textAlign: "start"
      }}
    >
      <span style={{ minWidth: 28, textAlign: "end", color: palette.inkMuted }}>{line}</span>
      <span style={{ ...CLIPPED, whiteSpace: "pre" }}>
        {highlightRuns(text, positions).map((run, index) =>
          run.match ? (
            <mark
              key={index}
              style={{ background: "none", color: palette.accent, fontWeight: weights.semibold }}
            >
              {run.text}
            </mark>
          ) : (
            run.text
          )
        )}
      </span>
    </button>
  );
}
