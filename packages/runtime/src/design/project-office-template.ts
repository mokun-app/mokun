import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { asRecord, isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { relativeFile } from "./design-system-components.js";

/**
 * The slide catalog of a design system imported from an Office template: the
 * `office-template.json` the importer writes into the project's design-system
 * folder. Only what the `mokun/design-system` notice needs is read — the
 * layout names (what a deck slide declares as `data-layout`), their picture
 * files and the slide ratio; the placeholder boxes stay in the file.
 */

export const OFFICE_TEMPLATE_FILE = "office-template.json";

/**
 * Layouts read at all: a slide may declare any of them, and their pictures stay
 * out of the image listing.
 * @provenance cap
 */
const MAX_READ_LAYOUTS = 200;
/** @provenance cap */
const MAX_LAYOUT_NAME_LENGTH = 120;
/** @provenance cap */
const MAX_CATALOG_BYTES = 2_000_000;

/**
 * Slide formats a template can use, by width over height. The label names the
 * format in the notice; any other size is written as its decimal ratio.
 * @provenance external
 */
const SLIDE_FORMATS: ReadonlyArray<{ label: string; ratio: number }> = [
  { label: "16:9", ratio: 16 / 9 },
  { label: "16:10", ratio: 16 / 10 },
  { label: "4:3", ratio: 4 / 3 }
];
/** @provenance design */
const FORMAT_TOLERANCE = 0.01;

export interface ProjectOfficeTemplateLayout {
  /** Exactly as the catalog names it — the value of a slide's `data-layout`. */
  name: string;
  /** Rendered picture of the layout, relative to the design-system folder. */
  picture?: string;
}

export interface ProjectOfficeTemplate {
  /** The original template file, relative to the design-system folder. */
  source: string;
  /** `16:9`, `4:3`, … or a decimal ratio (`2.40:1`). */
  slideRatio: string;
  layouts: ProjectOfficeTemplateLayout[];
  /** Every read layout's picture file: references of the layouts, not images a page links. */
  pictureFiles: string[];
}

function slideRatioLabel(widthEmu: number, heightEmu: number): string {
  const ratio = widthEmu / heightEmu;
  const known = SLIDE_FORMATS.find(
    (format) => Math.abs(format.ratio / ratio - 1) < FORMAT_TOLERANCE
  );
  return known?.label ?? `${ratio.toFixed(2)}:1`;
}

function layoutOf(value: unknown): ProjectOfficeTemplateLayout | undefined {
  const record = asRecord(value);
  const name = record?.name;
  if (typeof name !== "string" || name.length === 0 || name.length > MAX_LAYOUT_NAME_LENGTH) {
    return undefined;
  }
  if (/\p{Cc}/u.test(name)) return undefined;
  const picture = relativeFile(record?.picture);
  return picture ? { name, picture } : { name };
}

/** The catalog of a parsed `office-template.json`, or undefined when its shape does not hold. */
export function parseOfficeTemplate(raw: unknown): ProjectOfficeTemplate | undefined {
  if (!isRecord(raw)) return undefined;
  const source = relativeFile(raw.source);
  const size = asRecord(raw.slideSize);
  const widthEmu = size?.widthEmu;
  const heightEmu = size?.heightEmu;
  if (
    !source ||
    typeof widthEmu !== "number" ||
    typeof heightEmu !== "number" ||
    !(widthEmu > 0) ||
    !(heightEmu > 0) ||
    !Number.isFinite(widthEmu / heightEmu) ||
    !Array.isArray(raw.layouts)
  ) {
    return undefined;
  }
  const seen = new Set<string>();
  const layouts: ProjectOfficeTemplateLayout[] = [];
  for (const entry of raw.layouts.slice(0, MAX_READ_LAYOUTS)) {
    const layout = layoutOf(entry);
    // A repeated name cannot say which layout a slide means: the first one stands.
    if (!layout || seen.has(layout.name)) continue;
    seen.add(layout.name);
    layouts.push(layout);
  }
  if (layouts.length === 0) return undefined;
  return {
    source,
    slideRatio: slideRatioLabel(widthEmu, heightEmu),
    layouts,
    pictureFiles: layouts.flatMap((layout) => (layout.picture ? [layout.picture] : []))
  };
}

/** The Office-template catalog in a design-system folder, when it has one that reads. */
export function readOfficeTemplate(filesDir: string): ProjectOfficeTemplate | undefined {
  const file = path.join(filesDir, OFFICE_TEMPLATE_FILE);
  try {
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.size > MAX_CATALOG_BYTES) return undefined;
    return parseOfficeTemplate(JSON.parse(readFileSync(file, "utf8")));
  } catch (error) {
    noteSuppressedError("project-office-template.project-office-template.read", error, "probe");
    return undefined;
  }
}
