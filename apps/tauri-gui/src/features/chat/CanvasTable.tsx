import { useEffect, useState, type JSX } from "react";
import {
  tableFooter,
  type TablePreview,
  type TablePreviewView
} from "../../domain/table-preview.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { PageSkeleton } from "../../ui/primitives/PageSkeleton.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  weights,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { HorizontalStrip } from "../../ui/primitives/HorizontalStrip.js";

export type ReadTablePreview = (path: string) => Promise<TablePreviewView>;

/** Width for a column from its longest text in the first rows. */
function columnWidth(table: TablePreview, column: number): number {
  const sample = [
    table.columns[column] ?? "",
    ...table.rows.slice(0, 80).map((row) => row[column] ?? "")
  ];
  const longest = Math.max(...sample.map((text) => text.length));
  return Math.min(320, Math.max(64, Math.round(longest * 7.2 + 20)));
}

/**
 * CSV, TSV and spreadsheets as a grid with a sticky header and a sheet switch
 * — the runtime's tables (`readTablePreview`), never parsed here.
 */
export function CanvasTable({
  mode,
  path,
  read,
  revision
}: {
  mode: ThemeMode;
  path: string;
  read: ReadTablePreview;
  revision: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [view, setView] = useState<TablePreviewView | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void read(path).then((next) => {
      if (!cancelled) setView(next);
    });
    return () => {
      cancelled = true;
    };
  }, [path, read, revision]);
  if (view === null)
    return <PageSkeleton mode={mode} caption={uiText("chat.canvas.readingTable")} />;
  if (view.kind === "error") {
    return (
      <EmptyState
        mode={mode}
        glyph="table"
        title={uiText("chat.canvas.noTable")}
        text={view.message}
      />
    );
  }
  const table = view.tables.find((entry) => entry.name === sheet) ?? view.tables[0]!;
  const widths = table.columns.map((_, column) => columnWidth(table, column));
  const cell = {
    padding: "6px 8px",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    textAlign: "start"
  } as const;
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
      {view.tables.length > 1 ? (
        <HorizontalStrip style={{ padding: "8px 12px", flexShrink: 0 }}>
          <SegmentedControl
            mode={mode}
            label={uiText("chat.canvas.sheet")}
            value={table.name}
            onChange={setSheet}
            segments={view.tables.map((entry) => ({
              value: entry.name,
              label: entry.name,
              title: entry.name
            }))}
          />
        </HorizontalStrip>
      ) : null}
      <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
        <table
          aria-label={table.name}
          style={{
            borderCollapse: "collapse",
            tableLayout: "fixed",
            ...sizeStyle("caption"),
            color: palette.inkSecondary
          }}
        >
          <colgroup>
            <col style={{ width: 52 }} />
            {widths.map((width, index) => (
              <col key={index} style={{ width }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th
                aria-label={uiText("chat.canvas.row")}
                style={{ ...cell, position: "sticky", top: 0, background: palette.panelBackground }}
              />
              {table.columns.map((column, index) => (
                <th
                  key={index}
                  scope="col"
                  title={column}
                  style={{
                    ...cell,
                    position: "sticky",
                    top: 0,
                    fontWeight: weights.semibold,
                    color: palette.ink,
                    background: palette.panelBackground,
                    borderBottom: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`
                  }}
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, rowIndex) => (
              <tr
                key={rowIndex}
                style={{
                  background:
                    rowIndex % 2 === 1 ? withAlpha(palette.panelMuted, 0.35) : "transparent"
                }}
              >
                <td
                  style={{
                    ...cell,
                    textAlign: "end",
                    fontFamily: fontStacks.mono,
                    color: palette.inkMuted
                  }}
                >
                  {rowIndex + 1}
                </td>
                {table.columns.map((_, column) => (
                  <td key={column} title={row[column] ?? ""} style={cell}>
                    {row[column] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <span
        style={{
          flexShrink: 0,
          padding: "6px 0",
          textAlign: "center",
          ...sizeStyle("caption"),
          color: palette.inkMuted,
          borderTop: `1px solid ${withAlpha(palette.borderSoft, 0.75)}`
        }}
      >
        {tableFooter(table)}
      </span>
    </div>
  );
}
