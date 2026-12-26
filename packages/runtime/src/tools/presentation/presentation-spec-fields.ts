/** The value normalizers of a slide spec: text, bullets, columns, tables, free text and links. */

import { coerceLooseJsonValue } from "../../agent/dialect/tool-arg-json.js";
import { coerceObject, unwrapRowCells } from "../office-table-normalize.js";
import type {
  BulletItem,
  ColumnContent,
  SlideSpec,
  SlideTableSpec
} from "./presentation-generator.js";

export function toString(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
}

export function normalizeBullets(value: unknown): BulletItem[] {
  const coerced = coerceLooseJsonValue(value);
  if (!Array.isArray(coerced)) return [];
  return coerced
    .map((item): BulletItem | null => {
      if (typeof item === "string" || typeof item === "number") {
        const text = String(item).trim();
        return text ? { text } : null;
      }
      const record = coerceObject(item);
      if (!record) return null;
      const text = toString(record.text ?? record.title ?? record.body);
      if (!text) return null;
      const bullet: BulletItem = { text };
      if (typeof record.level === "number") bullet.level = Math.min(3, Math.max(0, record.level));
      if (typeof record.bold === "boolean") bullet.bold = record.bold;
      const icon = toString(record.icon);
      if (icon) bullet.icon = icon;
      return bullet;
    })
    .filter((item): item is BulletItem => item !== null);
}

export function normalizeColumn(value: unknown): ColumnContent | undefined {
  const record = coerceObject(value);
  if (!record) return undefined;
  const bullets = normalizeBullets(record.bullets);
  const out: ColumnContent = {};
  const heading = toString(record.heading ?? record.title);
  const body = toString(record.body ?? record.text);
  if (heading) out.heading = heading;
  if (body) out.body = body;
  if (bullets.length > 0) out.bullets = bullets;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeTable(value: unknown): SlideTableSpec | undefined {
  const record = coerceObject(value);
  if (!record) return undefined;
  const columnsRaw = coerceLooseJsonValue(record.columns);
  const rowsRaw = coerceLooseJsonValue(record.rows);
  const columns = Array.isArray(columnsRaw)
    ? columnsRaw
        .map(toString)
        .filter((column): column is string => Boolean(column))
        .slice(0, 24)
    : [];
  const rows = Array.isArray(rowsRaw)
    ? rowsRaw
        .map(unwrapRowCells)
        .filter(Array.isArray)
        .map((row) =>
          row
            .map((cell) =>
              cell === null || ["string", "number", "boolean"].includes(typeof cell)
                ? (cell as string | number | boolean | null)
                : String(cell)
            )
            .slice(0, 24)
        )
        .slice(0, 80)
    : [];
  if (columns.length === 0) return undefined;
  const table: SlideTableSpec = {
    columns,
    rows
  };
  if (typeof record.zebra === "boolean") table.zebra = record.zebra;
  const headerFill = toString(record.headerFill);
  const headerColor = toString(record.headerColor);
  const zebraFill = toString(record.zebraFill);
  const borderColor = toString(record.borderColor);
  if (headerFill) table.headerFill = headerFill;
  if (headerColor) table.headerColor = headerColor;
  if (zebraFill) table.zebraFill = zebraFill;
  if (borderColor) table.borderColor = borderColor;
  return table;
}

export function normalizeBodyRuns(value: unknown): SlideSpec["bodyRuns"] {
  const coerced = coerceLooseJsonValue(value);
  if (!Array.isArray(coerced)) return undefined;
  const runs = coerced.flatMap((entry) => {
    if (typeof entry === "string" && entry.trim()) return [{ text: entry.trim() }];
    const record = coerceObject(entry);
    const text = toString(record?.text);
    if (!text) return [];
    const color = toString(record?.color);
    const link = toString(record?.link);
    return [
      {
        text,
        ...(typeof record?.bold === "boolean" ? { bold: record.bold } : {}),
        ...(typeof record?.italic === "boolean" ? { italic: record.italic } : {}),
        ...(typeof record?.underline === "boolean" ? { underline: record.underline } : {}),
        ...(color ? { color } : {}),
        ...(typeof record?.fontSize === "number" ? { fontSize: record.fontSize } : {}),
        ...(link ? { link } : {})
      }
    ];
  });
  return runs.length > 0 ? runs : undefined;
}

export function normalizeTextBoxes(value: unknown): SlideSpec["textBoxes"] {
  const coerced = coerceLooseJsonValue(value);
  if (!Array.isArray(coerced)) return undefined;
  const boxes = coerced.flatMap((entry) => {
    const record = coerceObject(entry);
    if (!record) return [];
    const x = typeof record.x === "number" ? record.x : null;
    const y = typeof record.y === "number" ? record.y : null;
    const width =
      typeof record.width === "number"
        ? record.width
        : typeof record.w === "number"
          ? record.w
          : null;
    const height =
      typeof record.height === "number"
        ? record.height
        : typeof record.h === "number"
          ? record.h
          : null;
    if (x === null || y === null || width === null || height === null) return [];
    const text = toString(record.text);
    const color = toString(record.color);
    const link = toString(record.link);
    return [
      {
        x,
        y,
        width,
        height,
        ...(text ? { text } : {}),
        ...(typeof record.fontSize === "number" ? { fontSize: record.fontSize } : {}),
        ...(typeof record.bold === "boolean" ? { bold: record.bold } : {}),
        ...(color ? { color } : {}),
        ...(link ? { link } : {})
      }
    ];
  });
  return boxes.length > 0 ? boxes : undefined;
}

export function normalizeLinks(value: unknown): SlideSpec["links"] {
  const coerced = coerceLooseJsonValue(value);
  if (!Array.isArray(coerced)) return undefined;
  const links = coerced.flatMap((entry) => {
    const record = coerceObject(entry);
    const text = toString(record?.text ?? (typeof entry === "string" ? entry : undefined));
    if (!text) return [];
    const url = toString(record?.url ?? record?.href);
    const targetSlide = typeof record?.targetSlide === "number" ? record.targetSlide : undefined;
    if (!url && targetSlide === undefined) return [];
    return [
      { text, ...(url ? { url } : {}), ...(targetSlide !== undefined ? { targetSlide } : {}) }
    ];
  });
  return links.length > 0 ? links : undefined;
}
