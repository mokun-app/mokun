/** Shared pieces of the files-changed card and its review sheet: stat badges, file glyph, link buttons, colored diff. */

import type { CSSProperties, JSX } from "react";
import { artifactKindIcon, artifactKindOf, fileKindTint } from "../../domain/artifact-kind.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { splitChangedPath } from "./files-review-expansion.js";

/** Green +N / red −N line counts (also the git strip's diff pill); locale-grouped digits. */
export function DiffStatBadges({
  mode,
  additions,
  deletions
}: {
  mode: ThemeMode;
  additions: number;
  deletions: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const format = (value: number): string => new Intl.NumberFormat(formatLocale).format(value);
  return (
    <span
      style={{
        display: "inline-flex",
        gap: 6,
        ...sizeStyle("caption", "semibold"),
        fontVariantNumeric: "tabular-nums"
      }}
    >
      {additions > 0 ? <span style={{ color: palette.success }}>+{format(additions)}</span> : null}
      {deletions > 0 ? <span style={{ color: palette.danger }}>−{format(deletions)}</span> : null}
    </span>
  );
}

/** Text-link action in the card/review rows (Review · Open · Undo). */
export function linkButtonStyle(color: string, busy = false): CSSProperties {
  return {
    padding: "2px 6px",
    margin: "-2px -6px",
    borderRadius: radii.segment,
    ...sizeStyle("caption", "semibold"),
    color,
    cursor: busy ? "wait" : "default",
    opacity: busy ? 0.6 : 1
  };
}

/** Per-file glyph from the artifact-kind table, tinted by the shared file-kind roles. */
export function FileKindGlyph({ mode, path }: { mode: ThemeMode; path: string }): JSX.Element {
  const kind = artifactKindOf(path);
  const palette = paletteFor(mode);
  const tone = fileKindTint(path);
  return (
    <span
      aria-hidden="true"
      style={{
        width: 18,
        flexShrink: 0,
        color: tone === "muted" ? palette.inkMuted : palette[tone],
        display: "inline-flex",
        justifyContent: "center"
      }}
    >
      <PhosphorGlyph id={artifactKindIcon(kind)} size={iconSizes.control} />
    </span>
  );
}

/** Colored unified diff — the review sheet's rows and the Canvas's "What changed". */
export function ReviewDiff({
  mode,
  diff,
  maxHeight = 220
}: {
  mode: ThemeMode;
  diff: string;
  /** Scroll cap; `null` lets the owner scroll (the Canvas). */
  maxHeight?: number | null;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <pre
      aria-label={uiText("chat.tool.diff")}
      style={{
        margin: 0,
        padding: 8,
        borderRadius: radii.row,
        border: `1px solid ${palette.borderSoft}`,
        background: palette.panelMuted,
        fontFamily: fontStacks.mono,
        ...sizeStyle("monoCaption"),
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
        ...(maxHeight === null ? {} : { maxHeight, overflowY: "auto" as const })
      }}
    >
      {diff.split("\n").map((line, index) => {
        let color = palette.inkSecondary;
        if (line.startsWith("+++") || line.startsWith("---")) color = palette.inkMuted;
        else if (line.startsWith("@@")) color = palette.accent;
        else if (line.startsWith("+")) color = palette.success;
        else if (line.startsWith("-")) color = palette.danger;
        return (
          <div key={index} style={{ color }}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}

/** A changed file's name, its folder muted beside it. */
export function ChangedPath({
  mode,
  path,
  muted
}: {
  mode: ThemeMode;
  path: string;
  muted: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  const { name, directory } = splitChangedPath(path);
  return (
    <>
      <span
        style={{
          ...sizeStyle("caption", "semibold"),
          color: muted ? palette.inkMuted : palette.ink,
          whiteSpace: "nowrap"
        }}
      >
        {name}
      </span>
      {directory ? (
        <span
          style={{
            ...sizeStyle("caption"),
            color: palette.inkMuted,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {directory}
        </span>
      ) : null}
    </>
  );
}
