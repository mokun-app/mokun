import type { InlineWidgetKind } from "../../../contracts/presentation-types.js";
import { normalizeChartSpec, type ChartSpec } from "../../chart/chart-spec.js";
import { coerceJsonArray } from "../../../utils/tool-arg-utils.js";
import { asRecordOrEmpty } from "../../../utils/unknown-record.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

const INLINE_WIDGET_TOOL_NAMES = new Set(["create_inline_widget"]);

/** Every widget kind the clients draw — the one list (event bridge reads it too). */
export const INLINE_WIDGET_KINDS: ReadonlySet<InlineWidgetKind> = new Set<InlineWidgetKind>([
  "table",
  "cards",
  "checklist",
  "metric-strip",
  "timeline",
  "image-gallery",
  "chart"
]);
const INLINE_WIDGET_TONES = new Set(["neutral", "success", "warning", "danger"]);
const MAX_WIDGET_URL_LENGTH = 8_192; // @provenance cap
const MAX_WIDGET_REPLIES = 4; // @provenance cap
const MAX_REPLY_BUTTON_CHARS = 120; // @provenance cap
const MAX_ITEM_REPLY_CHARS = 200; // @provenance cap
const IMAGE_EXT_RE = /\.(?:png|jpe?g|gif|webp|avif|svg)(?:$|[?#])/i;

// Remote images render inside the native chat UI, so only allow plain https
// URLs (no data:/file:/javascript: smuggling, no credentials, no raw IPs).
function safeImageUrl(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : compactWidgetString(value, "", 180);
  if (!raw) return "";
  if (raw.length > MAX_WIDGET_URL_LENGTH) return "";
  let url: URL;
  try {
    url = new URL(raw);
  } catch (error) {
    noteSuppressedError("inline-widget-handlers.safeImageUrl", error, "probe");
    return "";
  }
  if (url.protocol !== "https:") return "";
  if (url.username || url.password) return "";
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(url.hostname) || url.hostname === "localhost") return "";
  const token = url.searchParams.get("token");
  if (token?.startsWith("eyJ") && token.split(".").length < 3) return "";
  return url.toString();
}

function compactWidgetString(value: unknown, fallback = "", max = 180): string {
  if (typeof value === "string") return value.trim().slice(0, max);
  if (typeof value === "number" && Number.isFinite(value)) return String(value).slice(0, max);
  if (typeof value === "boolean") return String(value);
  return fallback;
}

/** Up to six table columns with safe keys. */
function normalizeColumns(value: unknown) {
  return coerceJsonArray(value)
    .slice(0, 6)
    .map((entry, index) => {
      const column = asRecordOrEmpty(entry);
      const key = compactWidgetString(column.key, `col_${index + 1}`, 40)
        .toLowerCase()
        .replace(/[^a-z0-9_ -]/g, "")
        .replace(/\s+/g, "_");
      return {
        key: key || `col_${index + 1}`,
        label: compactWidgetString(column.label, key || `Column ${index + 1}`, 50),
        ...(column.numeric === true ? { numeric: true } : {})
      };
    });
}

/** Up to twelve table rows, read by the column keys when there are columns. */
function normalizeRows(value: unknown, columns: ReturnType<typeof normalizeColumns>) {
  return coerceJsonArray(value)
    .slice(0, 12)
    .map((entry) => {
      const row = asRecordOrEmpty(entry);
      const out: Record<string, string | number | boolean | null> = {};
      const keys =
        columns.length > 0 ? columns.map((column) => column.key) : Object.keys(row).slice(0, 6);
      for (const key of keys) {
        const value = row[key];
        if (
          value === null ||
          typeof value === "string" ||
          typeof value === "number" ||
          typeof value === "boolean"
        ) {
          out[key] = typeof value === "string" ? value.slice(0, 160) : value;
        } else if (value !== undefined) {
          out[key] = compactWidgetString(value, "", 160);
        }
      }
      return out;
    });
}

/** Up to six metrics of a metric strip. */
function normalizeMetrics(value: unknown) {
  return coerceJsonArray(value)
    .slice(0, 6)
    .map((entry, index) => {
      const metric = asRecordOrEmpty(entry);
      const tone = compactWidgetString(metric.tone, "neutral", 20);
      return {
        label: compactWidgetString(metric.label, `Metric ${index + 1}`, 60),
        value: compactWidgetString(metric.value, "0", 80),
        ...(compactWidgetString(metric.detail, "", 140)
          ? { detail: compactWidgetString(metric.detail, "", 140) }
          : {}),
        tone: INLINE_WIDGET_TONES.has(tone) ? tone : "neutral"
      };
    });
}

/** Up to twelve cards, checklist entries, timeline steps or gallery pictures. */
function normalizeItems(value: unknown, kind: string) {
  return coerceJsonArray(value)
    .slice(0, 12)
    .map((entry, index) => {
      const item = asRecordOrEmpty(entry);
      const tone = compactWidgetString(item.tone, "neutral", 20);
      let imageUrl = safeImageUrl(item.imageUrl ?? item.image_url ?? item.image);
      const linkCandidate = item.linkUrl ?? item.link_url ?? item.url ?? item.link;
      const linkUrl = safeImageUrl(linkCandidate);
      // Gallery: promote page/image https URLs that look like direct images when
      // the model forgot imageUrl (common after a plain web_search).
      if (!imageUrl && kind === "image-gallery" && typeof linkCandidate === "string") {
        const promoted = safeImageUrl(linkCandidate);
        if (promoted && IMAGE_EXT_RE.test(promoted)) imageUrl = promoted;
      }
      const reply = compactWidgetString(item.reply, "", MAX_ITEM_REPLY_CHARS);
      return {
        title: compactWidgetString(item.title, `Item ${index + 1}`, 100),
        ...(compactWidgetString(item.subtitle, "", 140)
          ? { subtitle: compactWidgetString(item.subtitle, "", 140) }
          : {}),
        ...(compactWidgetString(item.detail, "", 220)
          ? { detail: compactWidgetString(item.detail, "", 220) }
          : {}),
        ...(compactWidgetString(item.status, "", 40)
          ? { status: compactWidgetString(item.status, "", 40) }
          : {}),
        ...(imageUrl ? { imageUrl } : {}),
        ...(linkUrl ? { linkUrl } : {}),
        ...(reply ? { reply } : {}),
        tone: INLINE_WIDGET_TONES.has(tone) ? tone : "neutral"
      };
    });
}

function normalizeInlineWidget(args: Record<string, unknown>) {
  const rawKind = compactWidgetString(args.kind, "cards", 40);
  const kind = INLINE_WIDGET_KINDS.has(rawKind as InlineWidgetKind) ? rawKind : "cards";
  const title = compactWidgetString(args.title, "Inline widget", 80);
  const subtitle = compactWidgetString(args.subtitle, "", 180);

  const columns = normalizeColumns(args.columns);
  const rows = normalizeRows(args.rows, columns);
  const metrics = normalizeMetrics(args.metrics);
  const items = normalizeItems(args.items, kind);

  const replies = [
    ...new Set(
      coerceJsonArray(args.replies)
        .map((entry) => compactWidgetString(entry, "", MAX_REPLY_BUTTON_CHARS))
        .filter(Boolean)
    )
  ].slice(0, MAX_WIDGET_REPLIES);

  return {
    kind,
    title,
    ...(subtitle ? { subtitle } : {}),
    ...(columns.length > 0 ? { columns } : {}),
    ...(rows.length > 0 ? { rows } : {}),
    ...(metrics.length > 0 ? { metrics } : {}),
    ...(items.length > 0 ? { items } : {}),
    ...(replies.length > 0 ? { replies } : {})
  };
}

/**
 * The chart of a `chart` widget: inline numbers through the one chart spec.
 * The drawing happens at presentation (`event-bridge-tool-widgets.ts`), so the
 * tool result the model reads carries the compact spec, not SVG markup.
 */
function normalizeWidgetChart(
  args: Record<string, unknown>
): { ok: true; spec: ChartSpec } | { ok: false; error: string } {
  const raw = asRecordOrEmpty(args.chart);
  if ("from" in raw) {
    return {
      ok: false,
      error:
        "chart widgets take inline numbers (categories + series); a chart from a file belongs in an artifact."
    };
  }
  return normalizeChartSpec(args.chart);
}

/** The content field a widget kind cannot be drawn without, and its expected shape. */
const REQUIRED_CONTENT: Partial<
  Record<InlineWidgetKind, { field: "rows" | "metrics" | "items"; shape: string }>
> = {
  table: { field: "rows", shape: "objects keyed by columns[].key" },
  "metric-strip": { field: "metrics", shape: "[{label,value,detail?,tone?}]" },
  cards: { field: "items", shape: "[{title,subtitle?,detail?,status?,tone?,reply?}]" },
  checklist: { field: "items", shape: "[{title,subtitle?,detail?,status?,tone?,reply?}]" },
  timeline: { field: "items", shape: "[{title,subtitle?,detail?,status?,tone?,reply?}]" }
};

function missingContentError(widget: ReturnType<typeof normalizeInlineWidget>): string | null {
  const need = REQUIRED_CONTENT[widget.kind as InlineWidgetKind];
  if (!need || (widget[need.field]?.length ?? 0) > 0) return null;
  return `${widget.kind} rejected: it needs ${need.field}[] (${need.shape}) — none were passed. Pass the ${need.field} array itself in this call; do not leave it empty.`;
}

export function handleInlineWidgetTool(name: string, args: Record<string, unknown>): string | null {
  if (!INLINE_WIDGET_TOOL_NAMES.has(name)) return null;
  if (name === "create_inline_widget") {
    const inlineWidget = normalizeInlineWidget(args);
    if (
      inlineWidget.kind === "image-gallery" &&
      !(inlineWidget.items ?? []).some((item) => "imageUrl" in item)
    ) {
      return JSON.stringify({
        success: false,
        retryable: true,
        error:
          'image-gallery rejected: no item had a valid https imageUrl. Re-run web_search with type:"images" (or kind:"images") and pass each result\'s imageUrl into items[]. Find og:image / <img src> via web_fetch only if image search is unavailable.'
      });
    }
    const missing = missingContentError(inlineWidget);
    if (missing) {
      return JSON.stringify({ success: false, retryable: true, error: missing });
    }
    if (inlineWidget.kind === "chart") {
      const chart = normalizeWidgetChart(args);
      if (!chart.ok) {
        return JSON.stringify({
          success: false,
          retryable: true,
          error: `chart rejected: ${chart.error}`
        });
      }
      return JSON.stringify({
        success: true,
        message: `Inline widget ready: ${inlineWidget.title}`,
        inlineWidget: { ...inlineWidget, chart: chart.spec }
      });
    }
    return JSON.stringify({
      success: true,
      message: `Inline widget ready: ${inlineWidget.title}`,
      inlineWidget
    });
  }

  return null;
}
