/**
 * Which layout a slide has and what it may carry: inference from the content,
 * the keys a layout excludes, and the fallbacks for a slide that cannot fill it.
 */

import { coerceObject } from "../office-table-normalize.js";
import type { OfficeIgnoredItem } from "../office-dropped.js";
import type { SlideLayout, SlideSpec } from "./presentation-generator.js";
import { normalizeBullets, toString } from "./presentation-spec-fields.js";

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

export function normalizeLayout(value: unknown): SlideLayout | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase().replace(/_/g, "-");
  return SLIDE_LAYOUTS.has(normalized as SlideLayout) ? (normalized as SlideLayout) : null;
}

export function layoutFromMalformedKey(record: Record<string, unknown>): SlideLayout | null {
  for (const key of Object.keys(record)) {
    const match = /^layout:\s*([a-z-]+)$/i.exec(key.trim());
    const layout = match ? normalizeLayout(match[1]) : null;
    if (layout) return layout;
  }
  return null;
}

export function inferLayout(record: Record<string, unknown>): SlideLayout {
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

export function applyLayoutExclusivity(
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

export function hydrateSlide(slide: SlideSpec, index: number, deckTitle: string): SlideSpec | null {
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
