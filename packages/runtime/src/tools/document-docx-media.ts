/**
 * DOCX pictures: workspace images and chart blocks, with the chart's data table
 * as the fallback when no chart renderer exists.
 */

import { readFile } from "node:fs/promises";

import type { ChartSpec } from "./chart/chart-spec.js";
import { chartWithoutCaption, renderChartSvg } from "./chart/chart-svg.js";
import { fitImage, readImageInfo } from "./document/image-size.js";
import type { DocumentBlock, DocumentTableSpec, DocumentTheme } from "./document-writer-types.js";
import { docxTable } from "./document-docx-table.js";
import type { DocxModule, DocxTheme } from "./document-docx-text.js";
import {
  tryResolveGrantedReadPath,
  type WorkspaceGrant
} from "./definitions/handlers/sandbox-roots.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

/** Page content width in px (docx transformation units) — pictures never exceed it. */
const DOCX_MAX_IMAGE_WIDTH = 600; // @provenance design the page content width, so a picture never overflows the text column

function pictureParagraph(
  docx: DocxModule,
  data: Buffer,
  requested: { width?: number; height?: number }
): import("docx").Paragraph | string {
  const info = readImageInfo(data);
  if (!info) return "unsupported image format (use PNG, JPEG, GIF or BMP)";
  if (info.type === "webp")
    return "WebP is not supported in Word documents — convert it to PNG or JPEG";
  const { ImageRun, Paragraph, AlignmentType } = docx;
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [
      new ImageRun({
        type: info.type,
        data,
        transformation: fitImage(info, requested, DOCX_MAX_IMAGE_WIDTH)
      })
    ]
  });
}

export async function imageParagraph(
  docx: DocxModule,
  src: string,
  workspaceRoot: string | undefined,
  requested: { width?: number; height?: number },
  grants: readonly WorkspaceGrant[] = []
): Promise<import("docx").Paragraph | string> {
  if (!workspaceRoot || !src.trim()) return "image src is empty";
  // Workspace + granted folders (the chat working folder, read grants).
  const abs = tryResolveGrantedReadPath(src, { workspaceRoot, grants }, { mustExist: true });
  if (!abs) return `image not found or outside the granted folders: ${src}`;
  try {
    return pictureParagraph(docx, await readFile(abs), requested);
  } catch (error) {
    return `image could not be read (${src}): ${unknownErrorMessage(error)}`;
  }
}

/** Chart block → PNG picture (Chromium raster of the shared SVG); null when no renderer. */
export async function chartParagraph(
  docx: DocxModule,
  chart: ChartSpec
): Promise<import("docx").Paragraph | null> {
  const { rasterizeSvg } = await import("./browser-verify/render-export.js");
  const png = await rasterizeSvg(
    renderChartSvg(chartWithoutCaption(chart)),
    chart.width,
    chart.height,
    2
  );
  if (!png) return null;
  const picture = pictureParagraph(docx, png, {
    width: Math.min(DOCX_MAX_IMAGE_WIDTH, chart.width)
  });
  return typeof picture === "string" ? null : picture;
}

/** Fallback when no renderer exists: the chart's data as a table. */
export function chartAsTable(chart: ChartSpec): DocumentTableSpec {
  if (chart.type === "scatter") {
    return {
      columns: ["x", ...chart.series.map((s) => s.name)],
      rows: (chart.series[0]?.x ?? []).map((x, i) => [
        x,
        ...chart.series.map((s) => s.values[i] ?? null)
      ])
    };
  }
  return {
    columns: ["", ...chart.series.map((s) => s.name)],
    rows: chart.categories.map((category, i) => [
      category,
      ...chart.series.map((s) => (Number.isFinite(s.values[i]) ? s.values[i]! : null))
    ])
  };
}

/** A chart block: its picture (or data table when no renderer exists) and caption. */
export async function chartBlockParagraphs(
  docx: DocxModule,
  block: DocumentBlock,
  theme: DocxTheme,
  docTheme: DocumentTheme | undefined,
  warnings: string[] | undefined
): Promise<Array<import("docx").Paragraph | import("docx").Table>> {
  const chart = block.chart;
  if (!chart) return [];
  const out: Array<import("docx").Paragraph | import("docx").Table> = [];
  const picture = await chartParagraph(docx, chart);
  if (picture) {
    out.push(picture);
  } else {
    warnings?.push(
      `chart "${chart.title ?? "untitled"}" was inserted as a data table (no chart renderer available)`
    );
    out.push(docxTable(docx, chartAsTable(chart), docTheme));
  }
  const caption = [chart.title, chart.source ?? ""].filter(Boolean).join(" — ");
  if (caption) {
    out.push(
      new docx.Paragraph({
        alignment: docx.AlignmentType.CENTER,
        spacing: { after: 160 },
        children: [new docx.TextRun({ text: caption, italics: true, font: theme.font, size: 18 })]
      })
    );
  }
  return out;
}

/** An image block: the picture (a problem goes to `warnings`) and its bookmarked caption. */
export async function imageBlockParagraphs(
  docx: DocxModule,
  block: DocumentBlock,
  theme: DocxTheme,
  context: {
    workspaceRoot: string | undefined;
    grants: readonly WorkspaceGrant[];
    warnings: string[] | undefined;
  }
): Promise<import("docx").Paragraph[]> {
  const spec = block.image;
  if (!spec) return [];
  const out: import("docx").Paragraph[] = [];
  const image = await imageParagraph(
    docx,
    spec.src,
    context.workspaceRoot,
    {
      ...(spec.width !== undefined ? { width: spec.width } : {}),
      ...(spec.height !== undefined ? { height: spec.height } : {})
    },
    context.grants
  );
  if (typeof image === "string") context.warnings?.push(image);
  else out.push(image);
  if (spec.caption) {
    const captionRun = new docx.TextRun({
      text: spec.caption,
      italics: true,
      font: theme.font,
      size: 18
    });
    const captionBookmark = spec.id || block.id;
    out.push(
      new docx.Paragraph({
        alignment: docx.AlignmentType.CENTER,
        spacing: { after: 160 },
        children: captionBookmark
          ? [new docx.Bookmark({ id: captionBookmark, children: [captionRun] })]
          : [captionRun]
      })
    );
  }
  return out;
}
