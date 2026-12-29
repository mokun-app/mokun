/** How full the model's context is, and with what. */

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";
import { readContextBreakdown } from "../../../tauri-gui/src/domain/context-breakdown.js";
import {
  buildContextBreakdownView,
  type ContextBreakdownView
} from "../../../tauri-gui/src/features/chat/context-breakdown-view.js";
import { uiText } from "../../../tauri-gui/src/i18n/ui-text.js";

import { compactNumber, spread, spreadKeepingRight } from "./lines.js";
import { paint } from "./theme.js";

/** Cells of the context meter. @provenance design */
const METER = 18;

type Scalars = ChatStoreView["stream"]["scalars"];

/** Null until the runtime has measured a request: a reopened chat is not an empty one. */
export function contextShare(scalars: Scalars): number | null {
  const [used, max] = [Number(scalars.contextTokens ?? 0), Number(scalars.maxContextTokens ?? 0)];
  return used > 0 && max > 0 ? Math.min(1, used / max) : null;
}

export const percent = (share: number): string => `${Math.round(share * 100)}%`;

function breakdownOf(scalars: Scalars): ContextBreakdownView | null {
  const breakdown = readContextBreakdown(scalars.contextBreakdown);
  if (!breakdown || contextShare(scalars) === null) return null;
  const { maxContextTokens, contextTokens } = scalars;
  return buildContextBreakdownView(
    breakdown,
    Number(maxContextTokens),
    Number(contextTokens),
    compactNumber
  );
}

/** The meter, and in a column with room to spare what fills it. */
export function contextRows(scalars: Scalars, width: number, room: number): string[] {
  const share = contextShare(scalars);
  if (share === null) return [];
  const filled = Math.max(1, Math.round(share * METER));
  const tone = scalars.contextUsageLevel === "normal" ? paint.brand : paint.warning;
  const meter = tone("━".repeat(filled)) + paint.faint("━".repeat(METER - filled));
  const rows = [paint.muted("Context"), spread(meter, paint.muted(percent(share)), width)];
  const parts = (breakdownOf(scalars)?.parts ?? [])
    .filter((part) => part.tokens > 0)
    .map((part) => paint.muted(spreadKeepingRight(part.label, part.tokensText, width)));
  return rows.length + parts.length <= room ? [...rows, ...parts] : rows;
}

/** Everything `/context` says. */
export function contextReport(scalars: Scalars, width: number): string[] {
  const share = contextShare(scalars);
  const max = compactNumber(Number(scalars.maxContextTokens ?? 0));
  if (share === null)
    return [paint.muted(`${max} tokens fit. How many are used shows after the next message.`)];
  const used = compactNumber(Number(scalars.contextTokens));
  const view = breakdownOf(scalars);
  const rows = [`${used} of ${max} tokens · ${percent(share)}`];
  if (!view) return rows;
  rows.push(paint.muted(`${view.compactsAtText} · ${view.leftText}`));
  const row = (label: string, meta: string | null, value: string) =>
    spreadKeepingRight([label, paint.muted(meta ?? "")].filter(Boolean).join("  "), value, width);
  for (const part of view.parts) {
    const share = [part.tokensText, part.percentText].filter(Boolean).join(" · ");
    rows.push("", paint.bold(row(part.label, part.meta, share)));
    rows.push(
      ...part.items.map((item) => paint.muted(row(`  ${item.label}`, item.meta, item.tokens)))
    );
  }
  if (view.free) {
    const free = `${view.free.tokensText} · ${view.free.percentText}`;
    rows.push("", row(uiText("contextBreakdown.free"), null, free));
  }
  return rows;
}
