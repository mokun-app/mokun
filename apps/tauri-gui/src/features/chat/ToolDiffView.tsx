/**
 * Inline diff of a tool row — Swift `ToolDiffPreview`: Before / After columns
 * with line numbers and red / green row tints when the pane is wide enough,
 * the unified list otherwise; a toggle switches (kept per browser), and a long
 * diff opens a window of rows at a time.
 */

import type { JSX } from "react";
import { useMemo, useState } from "react";
import { uiText } from "../../i18n/ui-text.js";
import {
  chatSize,
  fontStacks,
  opacity,
  paletteFor,
  radii,
  typeScale,
  weights,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { useChatAppearancePrefs } from "./use-chat-appearance-prefs.js";
import {
  DIFF_WINDOW_ROWS,
  layoutLength,
  diffTargetPath,
  parseUnifiedDiff,
  windowRowCounts,
  type DiffHunk,
  type DiffLine
} from "./tool-diff-rows.js";
import {
  LineComments,
  LineNumber,
  commentClick,
  commentLines,
  type LineCommenting
} from "./ChangeLineComments.js";
import { DiffHunkHeader, type HunkControl } from "./DiffHunkHeader.js";
import { SyntaxRuns } from "./SyntaxRuns.js";
import { useDiffSyntax, type DiffSide } from "./use-diff-syntax.js";
import { DiffLayoutToggle, usePreferSideBySide } from "./DiffLayoutToggle.js";
import type { SyntaxRun } from "../editor/editor-highlight.js";
import { useElementWidth } from "./use-element-width.js";

/**
 * Two columns need this much width (`ToolDiffMetrics.sideBySideMinWidth`).
 * @provenance design
 */
const SIDE_BY_SIDE_MIN_WIDTH = 520;

interface Tones {
  tint: (line: DiffLine | null) => string;
  ink: (line: DiffLine | null) => string;
}

function tonesFor(mode: ThemeMode): Tones {
  const palette = paletteFor(mode);
  return {
    tint: (line) =>
      line?.kind === "removed"
        ? withAlpha(palette.danger, opacity.tint)
        : line?.kind === "added"
          ? withAlpha(palette.success, opacity.tint)
          : "transparent",
    ink: (line) =>
      line?.kind === "removed"
        ? withAlpha(palette.danger, opacity.nearSolid)
        : line?.kind === "added"
          ? withAlpha(palette.success, opacity.nearSolid)
          : palette.inkSecondary
  };
}

function Cell({
  line,
  runs,
  target,
  commenting,
  tones,
  mode,
  divider
}: {
  line: DiffLine | null;
  runs: SyntaxRun[] | undefined;
  /** The line a comment made here lands on. */
  target: DiffLine | null;
  commenting: LineCommenting | undefined;
  tones: Tones;
  mode: ThemeMode;
  divider: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      onClick={commentClick(commenting, target)}
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: 6,
        padding: "4px 8px",
        minWidth: 0,
        background: tones.tint(line),
        borderInlineEnd: divider ? `1px solid ${withAlpha(palette.borderSoft, opacity.dimmed)}` : 0
      }}
    >
      <LineNumber
        line={line}
        target={target}
        commenting={commenting}
        style={{ width: 34, flexShrink: 0, textAlign: "end", color: palette.inkMuted }}
      />
      <span
        style={{
          flex: 1,
          minWidth: 0,
          color: runs ? palette.ink : tones.ink(line),
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          display: "-webkit-box",
          WebkitLineClamp: "var(--cx-diff-line-clamp, 2)",
          WebkitBoxOrient: "vertical",
          overflow: "hidden"
        }}
      >
        <SyntaxRuns runs={runs} text={line?.text ?? ""} />
      </span>
    </div>
  );
}

interface HunkProps {
  hunk: DiffHunk;
  rows: number;
  path: string | undefined;
  mode: ThemeMode;
  tones: Tones;
  commenting: LineCommenting | undefined;
}

function SideBySideHunk({ hunk, rows, path, mode, tones, commenting }: HunkProps): JSX.Element {
  const palette = paletteFor(mode);
  const syntax = useDiffSyntax(hunk, rows, path, mode);
  const title = (text: string): JSX.Element => (
    <div
      style={{
        padding: "6px 8px",
        background: withAlpha(palette.panelMuted, opacity.dimmed),
        color: palette.inkMuted,
        fontFamily: fontStacks.chrome,
        fontWeight: weights.semibold
      }}
    >
      {text}
    </div>
  );
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
      {title(uiText("chat.tool.before"))}
      {title(uiText("chat.tool.after"))}
      {hunk.rows.slice(0, rows).map((row, index) => {
        const cell = { commenting, tones, mode };
        const context = row.before?.kind === "context" ? (row.after ?? row.before) : null;
        const runs = (side: DiffSide): SyntaxRun[] | undefined =>
          row[side] ? syntax(row[side], side) : undefined;
        return (
          <div key={index} style={{ display: "contents" }}>
            <Cell
              line={row.before}
              runs={runs("before")}
              target={context ?? row.before}
              divider={true}
              {...cell}
            />
            <Cell
              line={row.after}
              runs={runs("after")}
              target={row.after}
              divider={false}
              {...cell}
            />
            <div style={{ gridColumn: "1 / -1" }}>
              <LineComments mode={mode} commenting={commenting} lines={commentLines(row)} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function UnifiedHunk({ hunk, rows, path, mode, tones, commenting }: HunkProps): JSX.Element {
  const palette = paletteFor(mode);
  const syntax = useDiffSyntax(hunk, rows, path, mode);
  return (
    <div>
      {hunk.unified.slice(0, rows).map((line, index) => (
        <div key={index}>
          <div
            onClick={commentClick(commenting, line)}
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 6,
              padding: "2px 8px",
              background: tones.tint(line)
            }}
          >
            <LineNumber
              line={line}
              commenting={commenting}
              style={{
                width: 34,
                flexShrink: 0,
                textAlign: "end",
                color: withAlpha(palette.inkMuted, opacity.dimmed)
              }}
            />
            <span
              style={{
                width: 8,
                flexShrink: 0,
                color: tones.ink(line),
                fontWeight: weights.semibold
              }}
            >
              {line.kind === "added" ? "+" : line.kind === "removed" ? "−" : ""}
            </span>
            <span
              style={{
                flex: 1,
                minWidth: 0,
                color: syntax(line) ? palette.ink : tones.ink(line),
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere"
              }}
            >
              <SyntaxRuns runs={syntax(line)} text={line.text} />
            </span>
          </div>
          <LineComments mode={mode} commenting={commenting} lines={[line]} />
        </div>
      ))}
    </div>
  );
}

function ShowMore({
  mode,
  count,
  onClick
}: {
  mode: ThemeMode;
  count: number;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        alignSelf: "flex-start",
        paddingInlineStart: 8,
        fontFamily: fontStacks.chrome,
        color: paletteFor(mode).inkMuted
      }}
    >
      {uiText("chat.tool.showMore", { count })}
    </button>
  );
}

/** One hunk under its header; paler while it is not chosen to go along. */
function HunkBox({
  sideBySide,
  control,
  ...hunkProps
}: HunkProps & { sideBySide: boolean; control: HunkControl | undefined }): JSX.Element {
  const { mode, hunk } = hunkProps;
  const staysBehind = control?.kind === "choice" && !control.chosen;
  const Hunk = sideBySide ? SideBySideHunk : UnifiedHunk;
  return (
    <div
      style={{
        borderRadius: radii.toolbarButton,
        border: `1px solid ${withAlpha(paletteFor(mode).borderSoft, opacity.dimmed)}`,
        overflow: "hidden"
      }}
    >
      <DiffHunkHeader mode={mode} text={hunk.header} control={control} />
      <div style={{ opacity: staysBehind ? opacity.dimmed : undefined }}>
        <Hunk {...hunkProps} />
      </div>
    </div>
  );
}

interface ToolDiffViewProps {
  mode: ThemeMode;
  diff: string;
  /** The file the diff is of, where its text has no file header. */
  path?: string | undefined;
  /** Present: a click on a line comments it. */
  commenting?: LineCommenting | undefined;
  /** What can be done with each hunk, named by its place in the diff. */
  hunkControl?: ((index: number) => HunkControl) | undefined;
}

export function ToolDiffView({
  mode,
  diff,
  path,
  commenting,
  hunkControl
}: ToolDiffViewProps): JSX.Element | null {
  const palette = paletteFor(mode);
  const { chatFontSize } = useChatAppearancePrefs();
  const hunks = useMemo(() => parseUnifiedDiff(diff), [diff]);
  const [preferSideBySide, setPreferSideBySide] = usePreferSideBySide();
  const [limit, setLimit] = useState(DIFF_WINDOW_ROWS);
  const [ref, width] = useElementWidth<HTMLDivElement>();
  if (!hunks) return null;
  const fits = width >= SIDE_BY_SIDE_MIN_WIDTH;
  const sideBySide = preferSideBySide && fits;
  const counts = windowRowCounts(hunks, limit, sideBySide);
  const total = hunks.reduce((sum, hunk) => sum + layoutLength(hunk, sideBySide), 0);
  const remaining = Math.max(0, total - limit);
  const tones = tonesFor(mode);
  const hunkProps = (hunk: DiffHunk, index: number): HunkProps => ({
    hunk,
    rows: counts[index] ?? 0,
    path: path ?? diffTargetPath(diff),
    mode,
    tones,
    commenting
  });
  return (
    <div
      ref={ref}
      aria-label={uiText("chat.tool.diff")}
      style={{ display: "flex", flexDirection: "column", gap: 6 }}
    >
      {fits ? (
        <DiffLayoutToggle
          mode={mode}
          sideBySide={preferSideBySide}
          onChange={setPreferSideBySide}
        />
      ) : null}
      <div
        data-selectable=""
        style={{
          padding: 8,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          borderRadius: radii.row,
          border: `1px solid ${withAlpha(palette.borderSoft, opacity.dimmed)}`,
          background: withAlpha(palette.panelBackground, opacity.tintStrong),
          fontFamily: fontStacks.mono,
          fontSize: chatSize(chatFontSize, -4, typeScale.sectionLabel, typeScale.caption),
          lineHeight: 1.3
        }}
      >
        {hunks.map((hunk, index) =>
          (counts[index] ?? 0) > 0 ? (
            <HunkBox
              key={index}
              {...hunkProps(hunk, index)}
              sideBySide={sideBySide}
              control={hunkControl?.(index)}
            />
          ) : null
        )}
      </div>
      {remaining > 0 ? (
        <ShowMore mode={mode} count={remaining} onClick={() => setLimit(limit * 2)} />
      ) : null}
    </div>
  );
}
