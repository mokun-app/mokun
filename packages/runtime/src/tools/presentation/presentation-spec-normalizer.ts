import {
  coerceLooseJsonValue,
  repairJsonLikeToolString
} from "../../agent/dialect/tool-arg-json.js";
import { OFFICE_LIMITS } from "../definitions/office-spec-limits.js";
import { coerceObject, unwrapRowCells } from "../office-table-normalize.js";
import { normalizeChartSpec } from "../chart/chart-spec.js";
import {
  capWithDropped,
  type OfficeDroppedItem,
  type OfficeIgnoredItem,
  type OfficeInventoryEntry
} from "../office-dropped.js";
import type {
  BulletItem,
  ColumnContent,
  PresentationSpec,
  SlideLayout,
  SlideSpec,
  SlideTableSpec
} from "./presentation-generator.js";

const SLIDE_LAYOUTS = new Set<SlideLayout>([
  "title",
  "title-content",
  "two-column",
  "image-right",
  "image-left",
  "quote",
  "section",
  "bullets",
  "table",
  "chart",
  "blank"
]);

function parseLooseSlides(value: unknown): unknown {
  const coerced = coerceLooseJsonValue(value);
  if (coerced !== value || typeof value !== "string") return coerced;

  const repaired = repairJsonLikeSlidesString(value);

  if (repaired === value.trim()) return coerced;
  return coerceLooseJsonValue(repaired);
}

/** A slide whose layout arrived as a key (`{"layout: section", …}`) — a quirk of this schema, repaired here. */
function repairJsonLikeSlidesString(value: string): string {
  return repairJsonLikeToolString(
    value
      .replace(/"layout:\s*([a-z-]+)"\s*,/g, '"layout":"$1",')
      .replace(/"layout:\s*([a-z-]+)"\s*}/g, '"layout":"$1"}')
  );
}

function toString(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
}

function normalizeLayout(value: unknown): SlideLayout | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase().replace(/_/g, "-");
  return SLIDE_LAYOUTS.has(normalized as SlideLayout) ? (normalized as SlideLayout) : null;
}

function layoutFromMalformedKey(record: Record<string, unknown>): SlideLayout | null {
  for (const key of Object.keys(record)) {
    const match = /^layout:\s*([a-z-]+)$/i.exec(key.trim());
    const layout = match ? normalizeLayout(match[1]) : null;
    if (layout) return layout;
  }
  return null;
}

function inferLayout(record: Record<string, unknown>): SlideLayout {
  if (coerceObject(record.columnLeft) || coerceObject(record.columnRight)) return "two-column";
  if (
    toString(record.quote) ||
    toString(record.quoteAttribution) ||
    toString(record.noteAttribution)
  ) {
    return "quote";
  }
  if (toString(record.sectionNumber)) return "section";
  if (toString(record.imageUrl)) return "image-right";
  if (normalizeBullets(record.bullets).length > 0) return "bullets";
  if (coerceObject(record.table)) return "table";
  if (coerceObject(record.chart)) return "chart";
  if (toString(record.body) || toString(record.subtitle)) return "title-content";
  if (toString(record.title ?? record.heading)) return "title";
  return "blank";
}

/** Layout-defining extras — companions (title/body/footnote/notes/chrome) stay. */
const SLIDE_EXCLUSIVE_KEYS = [
  "table",
  "chart",
  "columnLeft",
  "columnRight",
  "quote",
  "quoteAttribution",
  "imageUrl",
  "imageCaption",
  "sectionNumber"
] as const;

type SlideExclusiveKey = (typeof SLIDE_EXCLUSIVE_KEYS)[number];

const LAYOUT_EXCLUSIVE: Record<SlideLayout, readonly SlideExclusiveKey[]> = {
  title: [],
  "title-content": [],
  bullets: [],
  "two-column": ["columnLeft", "columnRight"],
  "image-right": ["imageUrl", "imageCaption"],
  "image-left": ["imageUrl", "imageCaption"],
  quote: ["quote", "quoteAttribution"],
  section: ["sectionNumber"],
  table: ["table"],
  chart: ["chart"],
  blank: []
};

function applyLayoutExclusivity(
  slide: SlideSpec,
  index: number
): { slide: SlideSpec; ignored?: OfficeIgnoredItem } {
  const allowed = new Set<string>(LAYOUT_EXCLUSIVE[slide.layout]);
  const next: SlideSpec = { ...slide };
  const keys: string[] = [];
  for (const key of SLIDE_EXCLUSIVE_KEYS) {
    if (next[key] == null) continue;
    if (allowed.has(key)) continue;
    delete next[key];
    keys.push(key);
  }
  if (keys.length === 0) return { slide: next };
  return {
    slide: next,
    ignored: { index, keys, reason: `slide layout is ${slide.layout}` }
  };
}

function normalizeBullets(value: unknown): BulletItem[] {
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

function normalizeColumn(value: unknown): ColumnContent | undefined {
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

function normalizeTable(value: unknown): SlideTableSpec | undefined {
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

function normalizeSlide(
  value: unknown,
  onIssue: (keys: string[], reason: string) => void = () => undefined
): SlideSpec | null {
  const record = coerceObject(value);
  if (!record) return null;
  const layout =
    normalizeLayout(record.layout) ?? layoutFromMalformedKey(record) ?? inferLayout(record);
  const bullets = normalizeBullets(record.bullets);
  const table = normalizeTable(record.table);
  const quote = toString(
    record.quote ?? (layout === "quote" ? (record.title ?? record.body) : undefined)
  );
  const quoteAttribution = toString(record.quoteAttribution ?? record.noteAttribution);
  const slide: SlideSpec = { layout };
  const title = toString(record.title ?? record.heading);
  const subtitle = toString(record.subtitle);
  const body = toString(record.body);
  const columnLeft = normalizeColumn(record.columnLeft);
  const columnRight = normalizeColumn(record.columnRight);
  const sectionNumber = toString(record.sectionNumber);
  const imageUrl = toString(record.imageUrl);
  const imageCaption = toString(record.imageCaption);
  const accentOverride = toString(record.accentOverride);
  const footnote = toString(record.footnote);
  const notes = toString(record.notes);
  if (title) slide.title = title;
  if (subtitle) slide.subtitle = subtitle;
  if (body) slide.body = body;
  if (bullets.length > 0) {
    slide.bullets = bullets;
  } else if (layout === "bullets" && subtitle) {
    const rawBullets = coerceLooseJsonValue(record.bullets);
    const icon =
      Array.isArray(rawBullets) && rawBullets.length > 0
        ? toString(coerceObject(rawBullets[0])?.icon)
        : undefined;
    slide.bullets = [{ text: subtitle, ...(icon ? { icon } : {}) }];
    delete slide.subtitle;
  }
  if (columnLeft) slide.columnLeft = columnLeft;
  if (columnRight) slide.columnRight = columnRight;
  if (quote) slide.quote = quote;
  if (quoteAttribution) slide.quoteAttribution = quoteAttribution;
  if (sectionNumber) slide.sectionNumber = sectionNumber;
  if (table) slide.table = table;
  if (record.chart !== undefined && record.chart !== null) {
    const chart = normalizeChartSpec(record.chart);
    if (chart.ok) slide.chart = chart.spec;
    else onIssue(["chart"], chart.error);
  }
  if (imageUrl) slide.imageUrl = imageUrl;
  if (imageCaption) slide.imageCaption = imageCaption;
  if (accentOverride) slide.accentOverride = accentOverride;
  if (footnote) slide.footnote = footnote;
  if (notes) slide.notes = notes;
  const background = toString(record.background);
  if (background) slide.background = background.replace(/^#/, "");
  const bodyRuns = normalizeBodyRuns(record.bodyRuns ?? record.runs);
  if (bodyRuns) slide.bodyRuns = bodyRuns;
  const textBoxes = normalizeTextBoxes(record.textBoxes);
  if (textBoxes) slide.textBoxes = textBoxes;
  const links = normalizeLinks(record.links);
  if (links) slide.links = links;
  const transition = toString(record.transition)?.toLowerCase();
  if (
    transition === "fade" ||
    transition === "push" ||
    transition === "wipe" ||
    transition === "split" ||
    transition === "reveal" ||
    transition === "cover" ||
    transition === "none"
  ) {
    slide.transition = transition;
  }
  const animation = toString(record.animation)?.toLowerCase();
  if (animation === "appear" || animation === "fade" || animation === "none") {
    slide.animation = animation;
  }
  const section = toString(record.section);
  if (section) slide.section = section;
  return slide;
}

function normalizeBodyRuns(value: unknown): SlideSpec["bodyRuns"] {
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

function normalizeTextBoxes(value: unknown): SlideSpec["textBoxes"] {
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

function normalizeLinks(value: unknown): SlideSpec["links"] {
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

function hasVisibleContent(slide: SlideSpec): boolean {
  return Boolean(
    slide.title ||
    slide.subtitle ||
    slide.body ||
    slide.quote ||
    slide.quoteAttribution ||
    slide.sectionNumber ||
    slide.imageUrl ||
    slide.imageCaption ||
    slide.footnote ||
    slide.table ||
    slide.chart ||
    slide.columnLeft ||
    slide.columnRight ||
    (slide.bullets?.length ?? 0) > 0 ||
    (slide.bodyRuns?.length ?? 0) > 0 ||
    (slide.textBoxes?.length ?? 0) > 0 ||
    (slide.links?.length ?? 0) > 0
  );
}

function hydrateSlide(slide: SlideSpec, index: number, deckTitle: string): SlideSpec | null {
  const out: SlideSpec = { ...slide };

  if (index === 0 && out.layout === "title" && !out.title) {
    out.title = deckTitle;
  }

  if (out.layout === "chart" && !out.chart) out.layout = "title-content";
  if (out.layout === "table" && !out.table) {
    if (!out.body && !out.subtitle && !out.bullets?.length) return null;
    out.layout = "title-content";
  }

  if (out.layout === "section" && !out.title && !out.subtitle && !out.sectionNumber) {
    return null;
  }

  if (out.layout === "quote" && !out.quote && !out.title && !out.body && !out.quoteAttribution) {
    return null;
  }

  const hasTextBullets = (out.bullets ?? []).some((bullet) => bullet.text.trim());
  if (out.layout === "bullets" && !hasTextBullets && out.subtitle) {
    const icon = out.bullets?.find((bullet) => bullet.icon)?.icon;
    out.bullets = [{ text: out.subtitle, ...(icon ? { icon } : {}) }];
    delete out.subtitle;
  }

  if (out.layout === "title-content" && !out.body && !out.bullets?.length && out.subtitle) {
    out.body = out.subtitle;
    delete out.subtitle;
  }

  if (out.layout === "blank" && hasVisibleContent(out)) {
    out.layout = out.bullets?.length ? "bullets" : "title-content";
  }

  return hasVisibleContent(out) ? out : null;
}

function capSlideExtras(slides: SlideSpec[]): {
  slides: SlideSpec[];
  dropped: OfficeDroppedItem[];
} {
  const dropped: OfficeDroppedItem[] = [];
  const next = slides.map((slide, index) => {
    const bullets = slide.bullets ?? [];
    const cappedBullets = capWithDropped(
      bullets,
      OFFICE_LIMITS.pptxBullets,
      "bullet",
      `bullet cap ${OFFICE_LIMITS.pptxBullets}`
    );
    dropped.push(...cappedBullets.dropped.map((item) => ({ ...item, id: `slide:${index}` })));
    const boxes = slide.textBoxes ?? [];
    const cappedBoxes = capWithDropped(
      boxes,
      OFFICE_LIMITS.pptxTextBoxes,
      "textbox",
      `textbox cap ${OFFICE_LIMITS.pptxTextBoxes}`
    );
    dropped.push(...cappedBoxes.dropped.map((item) => ({ ...item, id: `slide:${index}` })));
    return {
      ...slide,
      ...(slide.bullets ? { bullets: cappedBullets.kept } : {}),
      ...(slide.textBoxes ? { textBoxes: cappedBoxes.kept } : {})
    };
  });
  return { slides: next, dropped };
}

export function overlayPptxMeta(
  sidecar: PresentationSpec,
  incoming: PresentationSpec,
  args: Record<string, unknown>
): PresentationSpec {
  return {
    ...sidecar,
    ...(typeof args.title === "string" && args.title.trim() && incoming.title
      ? { title: incoming.title }
      : {}),
    ...(typeof args.author === "string" && incoming.author ? { author: incoming.author } : {}),
    ...(typeof args.company === "string" && incoming.company ? { company: incoming.company } : {}),
    ...(typeof args.themePreset === "string" && incoming.themePreset
      ? { themePreset: incoming.themePreset }
      : {}),
    ...(args.theme != null && incoming.theme ? { theme: incoming.theme } : {}),
    ...(args.slideNumber === true ? { slideNumber: true } : {}),
    ...(args.sections != null && incoming.sections ? { sections: incoming.sections } : {})
  };
}

function slidePreview(slide: SlideSpec): string {
  const raw =
    slide.title ||
    slide.quote ||
    slide.subtitle ||
    slide.body ||
    slide.bullets?.[0]?.text ||
    slide.table?.columns?.join(", ") ||
    slide.chart?.title ||
    (slide.sectionNumber != null ? String(slide.sectionNumber) : "");
  return String(raw).replace(/\s+/g, " ").trim().slice(0, 80);
}

export function presentationSlideInventory(slides: SlideSpec[]): OfficeInventoryEntry[] {
  return slides.map((slide, index) => ({
    index,
    type: slide.layout,
    preview: slidePreview(slide)
  }));
}

export function normalizePresentationSpecDetailed(
  input: PresentationSpec | Record<string, unknown>
): { spec: PresentationSpec; dropped: OfficeDroppedItem[]; ignored: OfficeIgnoredItem[] } {
  const raw = input as Record<string, unknown>;
  const title = toString(raw.title) ?? "Presentation";
  const slidesRaw = parseLooseSlides(raw.slides);
  const dropped: OfficeDroppedItem[] = [];
  const ignored: OfficeIgnoredItem[] = [];
  const recovered: SlideSpec[] = [];
  if (Array.isArray(slidesRaw)) {
    slidesRaw.forEach((entry, index) => {
      const slide = normalizeSlide(entry, (keys, reason) => ignored.push({ index, keys, reason }));
      const hydrated = slide ? hydrateSlide(slide, index, title) : null;
      if (!hydrated) {
        dropped.push({ index, kind: "slide", reason: "empty or unrecoverable slide" });
        return;
      }
      const exclusive = applyLayoutExclusivity(hydrated, index);
      recovered.push(exclusive.slide);
      if (exclusive.ignored) ignored.push(exclusive.ignored);
    });
  }
  const extras = capSlideExtras(recovered);
  dropped.push(...extras.dropped);
  const capped = capWithDropped(
    extras.slides,
    OFFICE_LIMITS.pptxSlides,
    "slide",
    `slide cap ${OFFICE_LIMITS.pptxSlides}`
  );
  dropped.push(...capped.dropped);
  const sectionsRaw = coerceLooseJsonValue(raw.sections);
  const sections = Array.isArray(sectionsRaw)
    ? sectionsRaw.flatMap((entry) => {
        const record = coerceObject(entry);
        const title = toString(record?.title ?? record?.name);
        const start =
          typeof record?.startSlide === "number"
            ? record.startSlide
            : typeof record?.start === "number"
              ? record.start
              : 0;
        return title ? [{ title, startSlide: Math.max(0, Math.floor(start)) }] : [];
      })
    : capped.kept
        .map((slide, index) => (slide.section ? { title: slide.section, startSlide: index } : null))
        .filter((entry): entry is { title: string; startSlide: number } => Boolean(entry));
  return {
    spec: {
      ...(input as PresentationSpec),
      title,
      slides: capped.kept,
      ...(raw.slideNumber === true ? { slideNumber: true } : {}),
      ...(sections.length > 0 ? { sections } : {})
    },
    dropped,
    ignored
  };
}

export function normalizePresentationSpec(
  input: PresentationSpec | Record<string, unknown>
): PresentationSpec {
  return normalizePresentationSpecDetailed(input).spec;
}
