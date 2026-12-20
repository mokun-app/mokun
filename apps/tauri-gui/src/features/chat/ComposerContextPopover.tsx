/**
 * What the composer's context ring opens, in Chat, Code and Design alike: the context window and,
 * when the runtime reports them, this run's and this chat's provider tokens and cost.
 * Nothing else about the session lives here.
 */

import { Fragment, type JSX } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PanelSection, PanelSectionHeader, PanelStack } from "../../ui/primitives/PanelList.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  type ThemeMode,
  lineHeights,
  sizeStyle
} from "../../ui/theme/tokens.js";
import {
  ASSUMED_CONTEXT_WINDOW_NOTE,
  contextMeterColor,
  contextMeterPercent,
  contextMeterRatio,
  type ContextMeterInput
} from "./ContextMeter.js";
import { ContextBar, ContextPartList } from "./ContextBreakdownList.js";
import { buildContextBreakdownView, type ContextBreakdownView } from "./context-breakdown-view.js";
import type { ContextBreakdown } from "../../domain/context-breakdown.js";
import { usageGridRows, type UsageGridRow } from "../../domain/usage-honesty.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { activeUiLocale, uiText } from "../../i18n/ui-text.js";

/**
 * Width of the popover card.
 * @provenance design
 */
export const CONTEXT_POPOVER_WIDTH = 368;

/**
 * Compact count in the app's display language without the system region ("16K", "65.5K"): an English UI on a
 * German-region system reads "8.19K". ICU rounds into the next unit.
 */
export function compactNumber(value: number, locale: string = activeUiLocale): string {
  return new Intl.NumberFormat(locale, {
    notation: "compact",
    // German writes 4100 but 19.600 by default: one column reads one way.
    useGrouping: "always",
    maximumSignificantDigits: 3
  }).format(value);
}

function cachePercent(ratio: number): string {
  return new Intl.NumberFormat(formatLocale, { style: "percent", maximumFractionDigits: 0 }).format(
    Math.min(Math.max(ratio, 0), 1)
  );
}

/** One cell of the usage grid: right-aligned, tabular digits, never wrapping. */
interface UsageCell {
  text: string;
  hint?: string | undefined;
  muted?: boolean;
}

/** `[label, tokens cell, cost cell]` — the cache share and the run / chat totals the runtime reported. */
type UsageRow = readonly [string, UsageCell | null, UsageCell | null];

function groupedNumber(value: number): string {
  return new Intl.NumberFormat(activeUiLocale, { useGrouping: "always" }).format(value);
}

function tokensCell(tokens: UsageGridRow["tokens"]): UsageCell | null {
  if (!tokens) return null;
  switch (tokens.kind) {
    case "total":
      return { text: uiText("contextBreakdown.tokens", { n: compactNumber(tokens.total) }) };
    case "split":
      return {
        text: uiText("contextBreakdown.tokens", {
          n: compactNumber(tokens.prompt + tokens.completion)
        }),
        hint: uiText("contextBreakdown.tokensIO", {
          input: groupedNumber(tokens.prompt),
          output: groupedNumber(tokens.completion)
        })
      };
    case "incomplete":
      return { text: uiText("contextBreakdown.incomplete"), hint: tokens.reason, muted: true };
  }
}

function usageRows(
  taskBudget: unknown,
  usageLedger: unknown,
  cacheHitRatio: number | null
): UsageRow[] {
  const rows: UsageRow[] = [];
  if (cacheHitRatio !== null)
    rows.push([uiText("contextBreakdown.fromCache"), { text: cachePercent(cacheHitRatio) }, null]);
  for (const row of usageGridRows(taskBudget, usageLedger))
    rows.push([
      uiText(row.scope === "run" ? "contextBreakdown.thisRun" : "contextBreakdown.thisChat"),
      tokensCell(row.tokens),
      row.cost ? { text: row.cost.value, hint: row.cost.hint } : null
    ]);
  return rows;
}

/**
 * Minimum width of the cost column, so amounts of different rows end on one edge.
 * @provenance design
 */
const USAGE_COST_MIN_WIDTH = 64;

function UsageGrid({ mode, rows }: { mode: ThemeMode; rows: readonly UsageRow[] }): JSX.Element {
  const palette = paletteFor(mode);
  const cell = (data: UsageCell | null, extra: object): JSX.Element => (
    <span
      title={data?.hint}
      style={{
        textAlign: "end",
        whiteSpace: "nowrap",
        fontVariantNumeric: "tabular-nums",
        ...sizeStyle("caption", "semibold"),
        lineHeight: lineHeights.badge,
        color: data?.muted ? palette.inkMuted : palette.ink,
        ...extra
      }}
    >
      {data?.text}
    </span>
  );
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `minmax(0, 1fr) auto minmax(${USAGE_COST_MIN_WIDTH}px, auto)`,
        columnGap: 12,
        rowGap: 4,
        alignItems: "baseline"
      }}
    >
      {rows.map(([label, tokens, cost]) => (
        <Fragment key={label}>
          <span
            style={{
              ...sizeStyle("caption", "medium"),
              lineHeight: lineHeights.badge,
              color: palette.inkMuted
            }}
          >
            {label}
          </span>
          {cell(tokens, {})}
          {cell(cost, {})}
        </Fragment>
      ))}
    </div>
  );
}

/** "12.3K" in big type, "/ 128K tokens" quiet beside it; the assumed window carries its note. */
function BigNumber({ mode, meter }: { mode: ThemeMode; meter: ContextMeterInput }): JSX.Element {
  const palette = paletteFor(mode);
  const { contextTokens, maxContextTokens } = meter;
  const known = maxContextTokens !== null && maxContextTokens > 0;
  if (!known)
    return (
      <span style={{ ...sizeStyle("label", "medium"), color: palette.inkMuted }}>
        {uiText("chat.overview.idle")}
      </span>
    );
  const max = compactNumber(maxContextTokens);
  return (
    <div
      title={meter.assumed ? ASSUMED_CONTEXT_WINDOW_NOTE : undefined}
      style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}
    >
      <span
        style={{
          ...sizeStyle("headline", "semibold"),
          fontFamily: fontStacks.chrome,
          lineHeight: 1.2,
          fontVariantNumeric: "tabular-nums",
          color: palette.ink
        }}
      >
        {compactNumber(contextTokens ?? 0)}
      </span>
      <span style={{ ...sizeStyle("label"), color: palette.inkSecondary }}>
        {uiText(meter.assumed ? "contextBreakdown.bigTailAssumed" : "contextBreakdown.bigTail", {
          max
        })}
      </span>
    </div>
  );
}

/** "Compacts at / left" beside the compact button (the button only where a send port exists). */
function CompactRow({
  mode,
  view,
  critical,
  generating,
  onCompact
}: {
  mode: ThemeMode;
  view: ContextBreakdownView;
  critical: boolean;
  generating: boolean;
  onCompact: (() => void) | undefined;
}): JSX.Element {
  const quiet = {
    ...sizeStyle("badge"),
    lineHeight: lineHeights.badge,
    color: paletteFor(mode).inkMuted
  } as const;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
        <span style={quiet}>{view.compactsAtText}</span>
        <span style={quiet}>{view.leftText}</span>
      </div>
      {onCompact ? (
        <Button
          mode={mode}
          size="compact"
          variant={critical ? "primary" : "secondary"}
          onClick={onCompact}
          style={{ marginInlineStart: "auto" }}
        >
          <PhosphorGlyph id="text-align-center" size={iconSizes.caption} />
          {uiText(generating ? "contextBreakdown.compactAfterRun" : "contextBreakdown.compactNow")}
        </Button>
      ) : null}
    </div>
  );
}

export function ComposerContextPopover({
  mode,
  meter,
  taskBudget,
  usageLedger,
  contextBreakdown = null,
  cacheHitRatio = null,
  generating = false,
  onCompact
}: {
  mode: ThemeMode;
  meter: ContextMeterInput;
  /** Live `taskBudget` scalar (provider-reported submit tokens). */
  taskBudget?: unknown;
  /** Live `usageLedger` scalar (the session honesty matrix). */
  usageLedger?: unknown;
  /** Runtime `contextBreakdown`; null before the first request of the chat. */
  contextBreakdown?: ContextBreakdown | null;
  /** Runtime `cacheHitRatio` (0..1); absent hides the row. */
  cacheHitRatio?: number | null;
  /** A run is in progress: the runtime queues the compaction until it ends. */
  generating?: boolean;
  /** Sends the `/compact` control; absent hides the button. */
  onCompact?: (() => void) | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  const ratio = contextMeterRatio(meter.contextTokens ?? 0, meter.maxContextTokens ?? 0);
  const percent = contextMeterPercent(meter);
  const view = contextBreakdown
    ? buildContextBreakdownView(
        contextBreakdown,
        meter.maxContextTokens,
        meter.contextTokens,
        compactNumber
      )
    : null;
  const usage = usageRows(taskBudget, usageLedger, cacheHitRatio);
  const critical = meter.level === "critical";
  const quiet = {
    ...sizeStyle("badge"),
    lineHeight: lineHeights.badge,
    color: palette.inkMuted
  } as const;
  return (
    <div style={{ padding: 14, fontFamily: fontStacks.chrome }}>
      <PanelStack mode={mode}>
        <PanelSection label={uiText("chat.overview.context")}>
          <PanelSectionHeader
            mode={mode}
            title={uiText("chat.overview.context")}
            accessory={
              percent === null ? undefined : (
                <span
                  style={{
                    ...sizeStyle("caption", "medium"),
                    color: contextMeterColor(mode, meter)
                  }}
                >
                  {uiText("contextBreakdown.used", { pct: percent })}
                </span>
              )
            }
          />
          <BigNumber mode={mode} meter={meter} />
          <ContextBar
            mode={mode}
            view={view}
            usedRatio={ratio}
            fallbackColor={
              critical ? palette.danger : meter.assumed ? palette.warning : palette.accent
            }
          />
          {view ? (
            <CompactRow
              mode={mode}
              view={view}
              critical={critical}
              generating={generating}
              onCompact={onCompact}
            />
          ) : null}
          {view ? <ContextPartList mode={mode} view={view} /> : null}
        </PanelSection>
        {usage.length > 0 ? (
          <PanelSection label={uiText("chat.overview.usage")}>
            <PanelSectionHeader mode={mode} title={uiText("chat.overview.usage")} />
            <UsageGrid mode={mode} rows={usage} />
          </PanelSection>
        ) : null}
      </PanelStack>
      {view ? (
        <div style={{ ...quiet, marginTop: 10 }}>{uiText("contextBreakdown.estimated")}</div>
      ) : null}
    </div>
  );
}
