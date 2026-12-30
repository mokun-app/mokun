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
import { useElementWidth } from "./use-element-width.js";

/**
 * Two columns need this much width (`ToolDiffMetrics.sideBySideMinWidth`).
 * @provenance design
 */
const SIDE_BY_SIDE_MIN_WIDTH = 520;
const PREFERENCE_KEY = "mokun.chat.diffSideBySide";

function readPreference(): boolean {
  try {
    return localStorage.getItem(PREFERENCE_KEY) !== "0";
  } catch {
    return true;
  }
}

function writePreference(sideBySide: boolean): void {
  try {
    localStorage.setItem(PREFERENCE_KEY, sideBySide ? "1" : "0");
  } catch {
    // The choice then lasts for this view only.
  }
}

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
  target,
  commenting,
  tones,
  mode,
  divider
}: {
  line: DiffLine | null;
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
          color: tones.ink(line),
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          display: "-webkit-box",
          WebkitLineClamp: "var(--cx-diff-line-clamp, 2)",
          WebkitBoxOrient: "vertical",
          overflow: "hidden"
        }}
      >
        {line?.text ?? ""}
      </span>
    </div>
  );
}

/** Two columns while side by side, a list otherwise (`rectangle.split.2x1` / `list.bullet`). */
function LayoutGlyph({ sideBySide }: { sideBySide: boolean }): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none">
      {sideBySide ? (
        <>
          <rect
            x="1.5"
            y="2.5"
            width="11"
            height="9"
            rx="2"
            stroke="currentColor"
            strokeWidth="1.3"
          />
          <path d="M7 2.8v8.4" stroke="currentColor" strokeWidth="1.3" />
        </>
      ) : (
        <path
          d="M2 3.5h10M2 7h10M2 10.5h10"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

function HeaderBand({ mode, text }: { mode: ThemeMode; text: string }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        padding: "6px 8px",
        background: withAlpha(palette.panelMuted, opacity.dimmed),
        color: withAlpha(palette.accent, opacity.nearSolid),
        fontWeight: weights.medium,
        overflowWrap: "anywhere"
      }}
    >
      {text}
    </div>
  );
}

interface HunkProps {
  hunk: DiffHunk;
  rows: number;
  mode: ThemeMode;
  tones: Tones;
  commenting: LineCommenting | undefined;
}

function SideBySideHunk({ hunk, rows, mode, tones, commenting }: HunkProps): JSX.Element {
  const palette = paletteFor(mode);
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
      <div style={{ gridColumn: "1 / -1" }}>
        <HeaderBand mode={mode} text={hunk.header} />
      </div>
      {title(uiText("chat.tool.before"))}
      {title(uiText("chat.tool.after"))}
      {hunk.rows.slice(0, rows).map((row, index) => {
        const cell = { commenting, tones, mode };
        const context = row.before?.kind === "context" ? (row.after ?? row.before) : null;
        return (
          <div key={index} style={{ display: "contents" }}>
            <Cell line={row.before} target={context ?? row.before} divider={true} {...cell} />
            <Cell line={row.after} target={row.after} divider={false} {...cell} />
            <div style={{ gridColumn: "1 / -1" }}>
              <LineComments mode={mode} commenting={commenting} lines={commentLines(row)} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function UnifiedHunk({ hunk, rows, mode, tones, commenting }: HunkProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div>
      <HeaderBand mode={mode} text={hunk.header} />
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
                color: tones.ink(line),
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere"
              }}
            >
              {line.text}
            </span>
          </div>
          <LineComments mode={mode} commenting={commenting} lines={[line]} />
        </div>
      ))}
    </div>
  );
}

export function ToolDiffView({
  mode,
  diff,
  commenting
}: {
  mode: ThemeMode;
  diff: string;
  /** Present: a click on a line comments it. */
  commenting?: LineCommenting | undefined;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const { chatFontSize } = useChatAppearancePrefs();
  const hunks = useMemo(() => parseUnifiedDiff(diff), [diff]);
  const [preferSideBySide, setPreferSideBySide] = useState(readPreference);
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
    mode,
    tones,
    commenting
  });
  const toggleLabel = uiText(
    preferSideBySide ? "chat.tool.inlineDiff" : "chat.tool.sideBySideDiff"
  );
  return (
    <div
      ref={ref}
      aria-label={uiText("chat.tool.diff")}
      style={{ display: "flex", flexDirection: "column", gap: 6 }}
    >
      {fits ? (
        <button
          type="button"
          title={toggleLabel}
          aria-label={toggleLabel}
          onClick={() => {
            writePreference(!preferSideBySide);
            setPreferSideBySide(!preferSideBySide);
          }}
          style={{ alignSelf: "flex-end", display: "inline-flex", color: palette.inkMuted }}
        >
          <LayoutGlyph sideBySide={preferSideBySide} />
        </button>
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
            <div
              key={index}
              style={{
                borderRadius: radii.toolbarButton,
                border: `1px solid ${withAlpha(palette.borderSoft, opacity.dimmed)}`,
                overflow: "hidden"
              }}
            >
              {sideBySide ? (
                <SideBySideHunk {...hunkProps(hunk, index)} />
              ) : (
                <UnifiedHunk {...hunkProps(hunk, index)} />
              )}
            </div>
          ) : null
        )}
      </div>
      {remaining > 0 ? (
        <button
          type="button"
          onClick={() => setLimit(limit + DIFF_WINDOW_ROWS)}
          style={{
            alignSelf: "flex-start",
            paddingInlineStart: 8,
            fontFamily: fontStacks.chrome,
            color: palette.inkMuted
          }}
        >
          {uiText("chat.tool.showMore", { count: remaining })}
        </button>
      ) : null}
    </div>
  );
}
