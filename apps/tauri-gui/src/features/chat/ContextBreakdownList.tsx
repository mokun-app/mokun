/**
 * The context popover's detail: the segmented bar (one segment per part, the compaction region
 * hatched) and the expandable category list. Decorative bar, numbers in the list.
 */

import { useState, type CSSProperties, type JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  iconSizes,
  lineHeights,
  paletteFor,
  radii,
  sizeStyle,
  tintColor,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import {
  DEFAULT_OPEN_PARTS,
  type ContextBreakdownView,
  type ContextItemView,
  type ContextPartView
} from "./context-breakdown-view.js";
import { uiText } from "../../i18n/ui-text.js";

/** @provenance design The bar's height in px, as the Mac `ComposerContextBar`. */
const BAR_HEIGHT = 10;
/** @provenance design An item's share bar in px, as the Mac list. */
const MINI_BAR_WIDTH = 56;
/** @provenance design The percent column in px: fits "100 %" in every shipped locale. */
const PERCENT_WIDTH = 40;
const quiet = { ...sizeStyle("caption"), lineHeight: lineHeights.caption } as const;
const truncated = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

/** The bar: segments sized by their share of the scale, then the hatched region and tick. */
export function ContextBar({
  mode,
  view,
  usedRatio,
  fallbackColor
}: {
  mode: ThemeMode;
  view: ContextBreakdownView | null;
  usedRatio: number;
  /** The fill before the first request (no parts yet). */
  fallbackColor: string;
}): JSX.Element {
  const palette = paletteFor(mode);
  const cut = view?.compactAtRatio ?? null;
  return (
    <div
      aria-hidden="true"
      style={{
        position: "relative",
        display: "flex",
        gap: 1,
        height: BAR_HEIGHT,
        borderRadius: radii.pill,
        overflow: "hidden",
        background: withAlpha(palette.panelMuted, 0.8)
      }}
    >
      {view ? (
        view.parts.map((part) => (
          <div
            key={part.kind}
            data-role="bar-segment"
            style={{
              width: `${(part.tokens / view.scaleTokens) * 100}%`,
              background: tintColor(mode, part.tint)
            }}
          />
        ))
      ) : (
        <div
          data-role="meter-fill"
          style={{
            width: `${Math.max(2, usedRatio * 100)}%`,
            borderRadius: radii.pill,
            background: fallbackColor
          }}
        />
      )}
      {cut === null ? null : <CompactionRegion mode={mode} from={cut} />}
    </div>
  );
}

function CompactionRegion({ mode, from }: { mode: ThemeMode; from: number }): JSX.Element {
  const ink = paletteFor(mode).ink;
  const stripes = `repeating-linear-gradient(135deg, ${withAlpha(ink, 0.16)} 0 1px, transparent 1px 3px)`;
  return (
    <>
      <div
        data-role="compaction-region"
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          right: 0,
          left: `${from * 100}%`,
          background: stripes
        }}
      />
      <div
        data-role="compaction-tick"
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          width: 2,
          left: `${from * 100}%`,
          background: ink
        }}
      />
    </>
  );
}

function Square({ color, outlined = false }: { color: string; outlined?: boolean }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      style={{
        flexShrink: 0,
        width: 9,
        height: 9,
        borderRadius: radii.glyph,
        ...(outlined
          ? { boxSizing: "border-box", border: `1px solid ${color}` }
          : { background: color })
      }}
    />
  );
}

function Numbers({
  mode,
  tokens,
  percent,
  strong = false
}: {
  mode: ThemeMode;
  tokens: string;
  percent: string;
  strong?: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  const num: CSSProperties = { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  return (
    <>
      <span
        style={{
          ...num,
          ...(strong ? sizeStyle("caption", "semibold") : sizeStyle("caption", "medium")),
          lineHeight: lineHeights.caption,
          color: palette.ink,
          marginInlineStart: "auto"
        }}
      >
        {tokens}
      </span>
      <span
        style={{
          ...num,
          ...quiet,
          width: PERCENT_WIDTH,
          textAlign: "end",
          color: palette.inkMuted
        }}
      >
        {percent}
      </span>
    </>
  );
}

function ItemRow({
  mode,
  item,
  color
}: {
  mode: ThemeMode;
  item: ContextItemView;
  color: string;
}): JSX.Element {
  const palette = paletteFor(mode);
  const small = { ...sizeStyle("badge"), lineHeight: lineHeights.badge } as const;
  return (
    <div
      data-role="context-item"
      style={{ display: "flex", alignItems: "center", gap: 8, paddingBlock: 2 }}
    >
      <span style={{ ...small, ...truncated, minWidth: 0, color: palette.inkSecondary }}>
        {item.label}
        {item.meta ? (
          <span style={{ marginInlineStart: 6, color: palette.inkMuted }}>{item.meta}</span>
        ) : null}
      </span>
      <span
        aria-hidden="true"
        style={{
          marginInlineStart: "auto",
          flexShrink: 0,
          width: MINI_BAR_WIDTH,
          height: 3,
          borderRadius: radii.pill,
          background: withAlpha(palette.panelMuted, 0.8)
        }}
      >
        <span
          style={{
            display: "block",
            width: `${item.share * 100}%`,
            height: "100%",
            borderRadius: radii.pill,
            background: color
          }}
        />
      </span>
      <span
        style={{
          ...small,
          fontVariantNumeric: "tabular-nums",
          minWidth: 36,
          textAlign: "end",
          color: palette.ink
        }}
      >
        {item.tokens}
      </span>
    </div>
  );
}

function PartRow({ mode, part }: { mode: ThemeMode; part: ContextPartView }): JSX.Element {
  const palette = paletteFor(mode);
  const [open, setOpen] = useState(DEFAULT_OPEN_PARTS.includes(part.kind));
  const color = tintColor(mode, part.tint);
  return (
    <div data-part={part.kind}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          width: "100%",
          paddingBlock: 4,
          padding: 0,
          textAlign: "start"
        }}
      >
        <span
          aria-hidden="true"
          style={{
            display: "inline-flex",
            color: palette.inkMuted,
            transform: open ? "rotate(90deg)" : undefined
          }}
        >
          <PhosphorGlyph id="caret-right" size={iconSizes.chevron} />
        </span>
        <Square color={color} />
        <span
          style={{
            ...sizeStyle("label", "medium"),
            lineHeight: lineHeights.label,
            ...truncated,
            minWidth: 0,
            color: palette.ink
          }}
        >
          {part.label}
          {part.meta ? (
            <span style={{ ...quiet, marginInlineStart: 6, color: palette.inkMuted }}>
              {part.meta}
            </span>
          ) : null}
        </span>
        <Numbers mode={mode} tokens={part.tokensText} percent={part.percentText} strong />
      </button>
      {open && part.items.length > 0 ? (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            margin: "2px 0 4px 6px",
            padding: "0 0 0 16px",
            borderInlineStart: `1px solid ${withAlpha(palette.borderSoft, 0.8)}`
          }}
        >
          {part.items.map((item) => (
            <ItemRow key={item.key} mode={mode} item={item} color={color} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** One row per part, then the non-interactive Free row. */
export function ContextPartList({
  mode,
  view
}: {
  mode: ThemeMode;
  view: ContextBreakdownView;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2, marginTop: 4 }}>
      {view.parts.map((part) => (
        <PartRow key={part.kind} mode={mode} part={part} />
      ))}
      {view.free ? (
        <div
          data-role="context-free"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            paddingBlock: 4,
            paddingInlineStart: iconSizes.chevron + 8
          }}
        >
          <Square color={palette.inkMuted} outlined />
          <span
            style={{
              ...sizeStyle("label", "medium"),
              lineHeight: lineHeights.label,
              color: palette.inkSecondary
            }}
          >
            {uiText("contextBreakdown.free")}
          </span>
          <Numbers mode={mode} tokens={view.free.tokensText} percent={view.free.percentText} />
        </div>
      ) : null}
    </div>
  );
}
