import {
  coerceLooseJsonValue,
  repairJsonLikeToolString
} from "../../agent/dialect/tool-arg-json.js";
import { OFFICE_LIMITS } from "../definitions/office-spec-limits.js";
import { coerceObject } from "../office-table-normalize.js";
import { normalizeChartSpec } from "../chart/chart-spec.js";
import {
  capWithDropped,
  type OfficeDroppedItem,
  type OfficeIgnoredItem,
  type OfficeInventoryEntry
} from "../office-dropped.js";
import type { PresentationSpec, SlideSpec } from "./presentation-generator.js";
import {
  applyLayoutExclusivity,
  hydrateSlide,
  inferLayout,
  layoutFromMalformedKey,
  normalizeLayout
} from "./presentation-slide-layout-rules.js";
import {
  normalizeBodyRuns,
  normalizeBullets,
  normalizeColumn,
  normalizeLinks,
  normalizeTable,
  normalizeTextBoxes,
  toString
} from "./presentation-spec-fields.js";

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

/** The optional styling and structure fields: background, rich runs, text boxes, links, motion, section. */
function applyStyleExtras(slide: SlideSpec, record: Record<string, unknown>): void {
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
  applyStyleExtras(slide, record);
  return slide;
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
