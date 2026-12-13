import { optionalString } from "./presentation-vocabulary.js";
import { isRecord } from "./is-record.js";

export const INLINE_WIDGET_KINDS = [
  "table",
  "cards",
  "checklist",
  "metric-strip",
  "timeline",
  "image-gallery",
  "chart"
] as const;

export type InlineWidgetKind = (typeof INLINE_WIDGET_KINDS)[number];

export type InlineWidgetTone = "neutral" | "success" | "warning" | "danger";

export interface InlineWidgetColumn {
  key: string;
  label: string;
  numeric?: boolean;
}

export interface InlineWidgetMetric {
  label: string;
  value: string;
  detail?: string;
  tone?: InlineWidgetTone;
}

export interface InlineWidgetItem {
  title: string;
  subtitle?: string;
  detail?: string;
  status?: string;
  tone?: InlineWidgetTone;
  imageUrl?: string;
  linkUrl?: string;
  /** Clicking the item sends this as the user's next message. */
  reply?: string;
}

/** The answered target of a widget: an item index or a follow-up reply index. */
export interface InlineWidgetChoiceView {
  item?: number;
  reply?: number;
}

export interface InlineWidgetView {
  kind: InlineWidgetKind;
  title: string;
  subtitle?: string;
  columns?: InlineWidgetColumn[];
  rows?: Array<Record<string, string | number | boolean | null>>;
  metrics?: InlineWidgetMetric[];
  items?: InlineWidgetItem[];
  /** Follow-up buttons; the text is the message a click sends (`chooseInlineWidgetReply`). */
  replies?: string[];
  /** chart: the runtime's drawing in host ink (`currentColor`). */
  chartSvg?: string;
  /** Set once the widget was answered — every other target is inert. */
  chosen?: InlineWidgetChoiceView;
}

function readInlineWidgetTone(value: unknown): InlineWidgetTone | undefined {
  return value === "neutral" || value === "success" || value === "warning" || value === "danger"
    ? value
    : undefined;
}

export function readInlineWidget(value: unknown): InlineWidgetView | undefined {
  if (!isRecord(value)) return undefined;
  if (
    typeof value.kind !== "string" ||
    !(INLINE_WIDGET_KINDS as readonly string[]).includes(value.kind)
  ) {
    return undefined;
  }
  if (typeof value.title !== "string") return undefined;
  const widget: InlineWidgetView = { kind: value.kind as InlineWidgetKind, title: value.title };
  const subtitle = optionalString(value.subtitle);
  if (subtitle !== undefined) widget.subtitle = subtitle;

  if (Array.isArray(value.columns)) {
    const columns: InlineWidgetColumn[] = [];
    for (const column of value.columns) {
      if (!isRecord(column) || typeof column.key !== "string" || typeof column.label !== "string") {
        continue;
      }
      columns.push({
        key: column.key,
        label: column.label,
        ...(column.numeric === true ? { numeric: true } : {})
      });
    }
    if (columns.length > 0) widget.columns = columns;
  }

  if (Array.isArray(value.rows)) {
    const rows: Array<Record<string, string | number | boolean | null>> = [];
    for (const row of value.rows) {
      if (!isRecord(row)) continue;
      const clean: Record<string, string | number | boolean | null> = {};
      for (const [key, cell] of Object.entries(row)) {
        if (
          cell === null ||
          typeof cell === "string" ||
          typeof cell === "number" ||
          typeof cell === "boolean"
        ) {
          clean[key] = cell;
        }
      }
      rows.push(clean);
    }
    widget.rows = rows;
  }

  if (Array.isArray(value.metrics)) {
    const metrics: InlineWidgetMetric[] = [];
    for (const metric of value.metrics) {
      if (
        !isRecord(metric) ||
        typeof metric.label !== "string" ||
        typeof metric.value !== "string"
      ) {
        continue;
      }
      const parsed: InlineWidgetMetric = { label: metric.label, value: metric.value };
      const detail = optionalString(metric.detail);
      if (detail !== undefined) parsed.detail = detail;
      const tone = readInlineWidgetTone(metric.tone);
      if (tone !== undefined) parsed.tone = tone;
      metrics.push(parsed);
    }
    widget.metrics = metrics;
  }

  if (Array.isArray(value.items)) {
    const items: InlineWidgetItem[] = [];
    for (const item of value.items) {
      if (!isRecord(item) || typeof item.title !== "string") continue;
      const parsed: InlineWidgetItem = { title: item.title };
      for (const key of ["subtitle", "detail", "status", "imageUrl", "linkUrl", "reply"] as const) {
        const text = optionalString(item[key]);
        if (text !== undefined) parsed[key] = text;
      }
      const tone = readInlineWidgetTone(item.tone);
      if (tone !== undefined) parsed.tone = tone;
      items.push(parsed);
    }
    widget.items = items;
  }

  if (Array.isArray(value.replies)) {
    const replies = value.replies.filter(
      (reply): reply is string => typeof reply === "string" && reply.trim().length > 0
    );
    if (replies.length > 0) widget.replies = replies;
  }
  const chartSvg = readChartSvg(value.chartSvg);
  if (chartSvg !== undefined) widget.chartSvg = chartSvg;
  const chosen = readInlineWidgetChoice(value.chosen);
  if (chosen !== undefined) widget.chosen = chosen;

  return widget;
}

/** The runtime's chart drawing only: one `<svg>`, no script or event attribute. */
function readChartSvg(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.startsWith("<svg ")) return undefined;
  if (/<script|<foreignObject|<[^>]*\son[a-z]+\s*=|javascript:/i.test(value)) return undefined;
  return value;
}

function readInlineWidgetChoice(value: unknown): InlineWidgetChoiceView | undefined {
  if (!isRecord(value)) return undefined;
  const index = (entry: unknown) =>
    typeof entry === "number" && Number.isInteger(entry) && entry >= 0 ? entry : undefined;
  const item = index(value.item);
  if (item !== undefined) return { item };
  const reply = index(value.reply);
  return reply !== undefined ? { reply } : undefined;
}
