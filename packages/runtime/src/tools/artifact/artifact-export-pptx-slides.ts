/**
 * Writes the slides of an editable deck: a slide's parts in stack order onto the
 * pptxgenjs slide, and the XML pass over the finished package (one paragraph
 * properties element, groups, table borders, picture patches).
 */

import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";

import type { PptxSlide } from "./artifact-export-pptx.js";
import type { SlideLayer, SlidePart } from "./artifact-export-pptx-layers.js";
import { applyTablePatches, type TableXmlPatch } from "./artifact-export-pptx-table-borders.js";
import { pptxChartCall } from "./artifact-export-pptx-charts.js";
import {
  applyGradientTextPatches,
  type GradientTextPatches
} from "./artifact-export-pptx-gradient-text.js";
import { groupSlideShapes } from "./artifact-export-pptx-groups.js";
import {
  applyPlaceholderPatches,
  type PlaceholderPatch
} from "./artifact-export-pptx-placeholders.js";
import {
  applyPicturePatches,
  partScope,
  type PicturePatches
} from "./artifact-export-pptx-pictures.js";
import {
  layerPicture,
  layerShape,
  slotShape,
  tableShape,
  textBoxShape
} from "./artifact-export-pptx-shapes.js";
import type { RunNode } from "../deck/deck-group-runs.js";

/** The shapes of one slide in stack order and the groups to write around them. */
export interface SlideGrouping {
  names: string[];
  tree: RunNode[];
}

/**
 * pptxgenjs writes a paragraph-properties element before every run, though a
 * paragraph has one, first. Slides and layouts keep the first of each
 * paragraph, and slides get their placeholders and their groups (pptxgenjs
 * cannot write either), and gradient text runs their `a:gradFill`.
 */
export function rewriteSlides(
  pptx: Buffer,
  groupings: ReadonlyArray<SlideGrouping | undefined>,
  tablePatches: ReadonlyArray<readonly TableXmlPatch[]>,
  placeholders: ReadonlyArray<readonly PlaceholderPatch[]>,
  inchPerPx: number,
  patches: PicturePatches,
  gradients: GradientTextPatches
): Buffer {
  const files = unzipSync(new Uint8Array(pptx));
  applyPicturePatches(files, patches);
  const out: Zippable = {};
  for (const [name, bytes] of Object.entries(files)) {
    const slideNumber = /^ppt\/slides\/slide(\d+)\.xml$/.exec(name)?.[1];
    if (slideNumber === undefined && !/^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(name)) {
      out[name] = [
        bytes,
        { level: name.startsWith("ppt/media/") && !name.endsWith(".svg") ? 0 : 6 }
      ];
      continue;
    }
    let xml = strFromU8(bytes).replace(/<a:p>[\s\S]*?<\/a:p>/g, (paragraph) => {
      let seen = false;
      return paragraph.replace(/<a:pPr\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/a:pPr>)/g, (properties) =>
        seen ? "" : ((seen = true), properties)
      );
    });
    const at = slideNumber === undefined ? -1 : Number(slideNumber) - 1;
    // Before the placeholders: a slide number field takes over the run's properties.
    const scope = partScope(name, xml)?.scope;
    if (scope && gradients.size > 0) xml = applyGradientTextPatches(xml, scope, gradients);
    if (tablePatches[at]?.length) xml = applyTablePatches(xml, tablePatches[at], inchPerPx);
    if (placeholders[at]?.length) xml = applyPlaceholderPatches(xml, placeholders[at], at + 1);
    const grouping = at < 0 ? undefined : groupings[at];
    if (grouping) xml = groupSlideShapes(xml, grouping.names, grouping.tree);
    out[name] = [strToU8(xml), { level: 6 }];
  }
  return Buffer.from(zipSync(out));
}

/** The names the parts get in the selection pane: "Picture 1", "Shape 1", "Text 1", "Chart 1", "Table 1" … */
export function partNames(parts: readonly SlidePart[]): string[] {
  const counts = { Picture: 0, "Picture Placeholder": 0, Shape: 0, Text: 0, Chart: 0, Table: 0 };
  return parts.map((part) => {
    const kind =
      "layer" in part
        ? part.layer.empty
          ? "Picture Placeholder"
          : part.layer.shape
            ? "Shape"
            : "Picture"
        : "box" in part
          ? "Text"
          : "chart" in part
            ? "Chart"
            : "Table";
    return `${kind} ${++counts[kind]}`;
  });
}

/** Writes a slide's parts in stack order; the tables' border patches come back for the post-process. */
export function writeSlideParts(
  slide: PptxSlide,
  parts: readonly SlidePart[],
  names: readonly string[],
  inchPerPx: number,
  notePicture: (name: string, layer: SlideLayer) => void
): TableXmlPatch[] {
  const tables: TableXmlPatch[] = [];
  parts.forEach((part, at) => {
    if ("layer" in part && part.layer.empty) {
      slide.addShape("rect", slotShape(part.layer, inchPerPx, names[at]!));
    } else if ("layer" in part && part.layer.shape) {
      const { type, options } = layerShape(part.layer, inchPerPx, names[at]!);
      slide.addShape(type, options);
      notePicture(names[at]!, part.layer);
    } else if ("layer" in part) {
      slide.addImage(layerPicture(part.layer, inchPerPx, names[at]!));
      notePicture(names[at]!, part.layer);
    } else if ("chart" in part) {
      const { type, data, options } = pptxChartCall(
        part.chart.declaration,
        part.chart,
        part.chart.look,
        inchPerPx
      );
      slide.addChart(type, data, { ...options, objectName: names[at]! });
    } else if ("table" in part) {
      const { rows, options } = tableShape(part.table, inchPerPx, names[at]!);
      slide.addTable(rows, options);
      tables.push({ name: names[at]!, borders: part.table.borders });
    } else {
      const { runs, options } = textBoxShape(part.box, inchPerPx, names[at]!);
      slide.addText(runs, options);
    }
  });
  return tables;
}
