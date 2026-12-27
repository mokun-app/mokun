/**
 * What the context popover's list shows, built from the runtime's `contextBreakdown`: labels and
 * metas in the UI language, a tint per part, and each number as a share of the window. Pure: the
 * runtime already scaled the parts, so nothing here rescales, re-sorts or classifies.
 */
import {
  isFixedItemKey,
  readContextBreakdown,
  type ContextBreakdown,
  type ContextItem,
  type ContextPart,
  type ContextPartKind
} from "../../domain/context-breakdown.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { uiText } from "../../i18n/ui-text.js";
import type { TintId } from "../../ui/theme/tokens.js";

export { readContextBreakdown };

/** The categorical tint of each part (Mac: `Palette/tint<Name>`). */
export const PART_TINTS: Readonly<Record<ContextPartKind, TintId>> = {
  system: "indigo",
  tools: "orange",
  context: "teal",
  conversation: "blue",
  toolResults: "purple",
  attachments: "pink"
};

/** Parts whose rows start expanded. */
export const DEFAULT_OPEN_PARTS: readonly ContextPartKind[] = ["tools", "toolResults"];

export interface ContextItemView {
  key: string;
  label: string;
  meta: string | null;
  tokens: string;
  /** The item's share of its part, 0..1 (the mini bar). */
  share: number;
}

export interface ContextPartView {
  kind: ContextPartKind;
  label: string;
  meta: string | null;
  tint: TintId;
  tokens: number;
  tokensText: string;
  percentText: string;
  items: ContextItemView[];
}

export interface ContextBreakdownView {
  parts: ContextPartView[];
  /** The scale of the bar and the percentages: the window, never less than what is used. */
  scaleTokens: number;
  free: { tokensText: string; percentText: string } | null;
  /** Where compaction starts as a share of the scale, or null when it is not inside the bar. */
  compactAtRatio: number | null;
  compactsAtText: string;
  leftText: string;
}

type Compact = (value: number) => string;

function percentText(tokens: number, scale: number): string {
  if (!(scale > 0) || tokens <= 0) return "";
  const share = tokens / scale;
  const text = new Intl.NumberFormat(formatLocale, {
    style: "percent",
    maximumFractionDigits: 0
  }).format(Math.max(share, 0.01));
  return share < 0.005 ? `<${text}` : text;
}

const COUNTED_KEYS: ReadonlySet<string> = new Set(["builtin", "skills", "toolCalls", "images"]);

function itemLabel(item: ContextItem): string {
  const { key } = item;
  if (/^mcp:./.test(key)) return uiText("contextBreakdown.mcpServer", { server: key.slice(4) });
  if (/^tool:./.test(key)) return key.slice(5);
  if (key === "otherTools") return uiText("contextBreakdown.moreTools", { n: item.count ?? 0 });
  if (!isFixedItemKey(key)) return uiText("contextBreakdown.unknownItem");
  return uiText(`contextBreakdown.item.${key}` as "contextBreakdown.item.rules");
}

/** An item's secondary text: `3×` for a tool name, the count for built-in, MCP, skills, calls, images. */
function itemMeta(item: ContextItem): string | null {
  if (item.count === undefined) return null;
  if (item.key.startsWith("tool:")) return uiText("contextBreakdown.times", { count: item.count });
  return COUNTED_KEYS.has(item.key) || item.key.startsWith("mcp:") ? String(item.count) : null;
}

function itemsOf(part: ContextPart, compact: Compact): ContextItemView[] {
  return part.items.map((item) => ({
    key: item.key,
    label: itemLabel(item),
    meta: itemMeta(item),
    tokens: compact(item.tokens),
    share: part.tokens > 0 ? Math.min(item.tokens / part.tokens, 1) : 0
  }));
}

function sumCounts(items: readonly ContextItem[], keep: (key: string) => boolean): number {
  return items.reduce((sum, item) => sum + (keep(item.key) ? (item.count ?? 0) : 0), 0);
}

/** A part's secondary text: tools offered, calls made, images attached. */
function partMeta(part: ContextPart): string | null {
  const count =
    part.kind === "tools"
      ? sumCounts(part.items, () => true)
      : part.kind === "toolResults"
        ? sumCounts(part.items, (key) => key.startsWith("tool:"))
        : part.kind === "attachments"
          ? sumCounts(part.items, (key) => key === "images")
          : 0;
  if (count <= 0) return null;
  const key =
    part.kind === "tools" ? "toolsMeta" : part.kind === "toolResults" ? "callsMeta" : "imagesMeta";
  return uiText(`contextBreakdown.${key}`, { count });
}

/**
 * The popover's list model. `windowTokens` is the model's window (null = unknown, the bar then
 * scales to the prompt itself); `usedTokens` is the header's `contextTokens`.
 */
export function buildContextBreakdownView(
  breakdown: ContextBreakdown,
  windowTokens: number | null,
  usedTokens: number | null,
  compact: Compact
): ContextBreakdownView {
  const used = usedTokens ?? breakdown.totalTokens;
  const known = windowTokens !== null && windowTokens > 0;
  const scaleTokens = known ? Math.max(windowTokens, breakdown.totalTokens) : breakdown.totalTokens;
  const parts = breakdown.parts.map((part) => ({
    kind: part.kind,
    label: uiText(`contextBreakdown.part.${part.kind}`),
    meta: partMeta(part),
    tint: PART_TINTS[part.kind],
    tokens: part.tokens,
    tokensText: compact(part.tokens),
    percentText: known ? percentText(part.tokens, scaleTokens) : "",
    items: itemsOf(part, compact)
  }));
  const freeTokens = known ? Math.max(0, windowTokens - used) : 0;
  const at = breakdown.compactAtTokens;
  const inBar = known && at > 0 && at < scaleTokens;
  return {
    parts,
    scaleTokens,
    free: known
      ? { tokensText: compact(freeTokens), percentText: percentText(freeTokens, scaleTokens) }
      : null,
    compactAtRatio: inBar ? at / scaleTokens : null,
    compactsAtText: uiText("contextBreakdown.compactsAt", { value: compact(at) }),
    leftText: uiText("contextBreakdown.left", { value: compact(Math.max(0, at - used)) })
  };
}
