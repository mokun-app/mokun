/**
 * What the composer's context ring opens, in Chat, Code and Design alike: the context window and,
 * when the runtime reports them, this submit's and this session's provider tokens and cost.
 * Nothing else about the session lives here.
 */

import type { JSX } from "react";
import { PanelSection, PanelSectionHeader, PanelStack } from "../../ui/primitives/PanelList.js";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  lineHeights,
  sizeStyle
} from "../../ui/theme/tokens.js";
import {
  ASSUMED_CONTEXT_WINDOW_NOTE,
  contextMeterRatio,
  type ContextMeterInput
} from "./ContextMeter.js";
import {
  hasUsageHonesty,
  usageHonestyRows,
  type UsageCostDisplay
} from "../../domain/usage-honesty.js";
import { activeUiLocale, uiText } from "../../i18n/ui-text.js";

/**
 * Width of the popover card.
 * @provenance design
 */
export const CONTEXT_POPOVER_WIDTH = 280;

/**
 * Compact count in the app's display language without the system region ("16K", "65.5K"): an English UI on a
 * German-region system reads "8.19K". ICU rounds into the next unit.
 */
export function compactNumber(value: number, locale: string = activeUiLocale): string {
  return new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumSignificantDigits: 3
  }).format(value);
}

/** `[label, value, hint?]` — the hint is the row tooltip (an estimated cost). */
type UsageRow = readonly [string, string, string?];

function costRow(cost: UsageCostDisplay): UsageRow {
  return cost.hint ? [cost.label, cost.value, cost.hint] : [cost.label, cost.value];
}

/** The usage rows the runtime reported, in the order: submit tokens, submit cost, session, cost. */
function usageRows(taskBudget: unknown, usageLedger: unknown): UsageRow[] {
  const usage = usageHonestyRows(taskBudget, usageLedger);
  if (!hasUsageHonesty(usage)) return [];
  const rows: UsageRow[] = [];
  if (usage.submitTokens) rows.push([uiText("chat.overview.thisSubmit"), usage.submitTokens]);
  if (usage.submitCost) rows.push(costRow(usage.submitCost));
  const session = usage.sessionIncomplete ?? usage.sessionTokens;
  if (session) rows.push([uiText("chat.overview.thisSession"), session]);
  if (usage.sessionCost) rows.push(costRow(usage.sessionCost));
  return rows;
}

function windowValue(meter: ContextMeterInput): { value: string; hint?: string } {
  const { contextTokens, maxContextTokens } = meter;
  if (maxContextTokens === null || !(maxContextTokens > 0)) {
    return { value: uiText("chat.overview.idle") };
  }
  const used = compactNumber(contextTokens ?? 0);
  const max = compactNumber(maxContextTokens);
  return meter.assumed
    ? {
        value: uiText("chat.overview.windowAssumed", { used, max }),
        hint: ASSUMED_CONTEXT_WINDOW_NOTE
      }
    : { value: `${used} / ${max}` };
}

function Row({
  mode,
  label,
  value,
  hint
}: {
  mode: ThemeMode;
  label: string;
  value: string;
  hint?: string | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      title={hint ? `${value} — ${hint}` : undefined}
      style={{ display: "flex", alignItems: "baseline", gap: 10, minWidth: 0 }}
    >
      <span
        style={{
          flexShrink: 0,
          ...sizeStyle("caption", "medium"),
          lineHeight: lineHeights.badge,
          color: palette.inkMuted
        }}
      >
        {label}
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          textAlign: "end",
          overflowWrap: "anywhere",
          ...sizeStyle("caption", "semibold"),
          lineHeight: lineHeights.badge,
          color: palette.ink
        }}
      >
        {value}
      </span>
    </div>
  );
}

export function ComposerContextPopover({
  mode,
  meter,
  taskBudget,
  usageLedger
}: {
  mode: ThemeMode;
  meter: ContextMeterInput;
  /** Live `taskBudget` scalar (provider-reported submit tokens). */
  taskBudget?: unknown;
  /** Live `usageLedger` scalar (the session honesty matrix). */
  usageLedger?: unknown;
}): JSX.Element {
  const palette = paletteFor(mode);
  const ratio = contextMeterRatio(meter.contextTokens ?? 0, meter.maxContextTokens ?? 0);
  const fill =
    meter.level === "critical" ? palette.danger : meter.assumed ? palette.warning : palette.accent;
  const windowRow = windowValue(meter);
  const usage = usageRows(taskBudget, usageLedger);
  return (
    <div style={{ padding: 14, fontFamily: fontStacks.chrome }}>
      <PanelStack mode={mode}>
        <PanelSection label={uiText("chat.overview.context")}>
          <PanelSectionHeader mode={mode} title={uiText("chat.overview.context")} />
          <Row
            mode={mode}
            label={uiText("chat.overview.window")}
            value={windowRow.value}
            hint={windowRow.hint}
          />
          <div
            aria-hidden="true"
            style={{
              height: 5,
              borderRadius: radii.pill,
              background: withAlpha(palette.panelMuted, 0.8),
              overflow: "hidden"
            }}
          >
            <div
              data-role="meter-fill"
              style={{
                width: `${Math.max(2, ratio * 100)}%`,
                height: "100%",
                borderRadius: radii.pill,
                background: fill
              }}
            />
          </div>
        </PanelSection>
        {usage.length > 0 ? (
          <PanelSection label={uiText("chat.overview.usage")}>
            <PanelSectionHeader mode={mode} title={uiText("chat.overview.usage")} />
            {usage.map(([label, value, hint]) => (
              <Row key={label} mode={mode} label={label} value={value} hint={hint} />
            ))}
          </PanelSection>
        ) : null}
      </PanelStack>
    </div>
  );
}
