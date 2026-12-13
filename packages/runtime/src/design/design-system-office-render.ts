import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { renderOfficeToPdf } from "../tools/document/office-render.js";
import { rasterizePdfPages } from "../tools/document/platform-services.js";
import { escapeXml, OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { appendSlide, emptyDeckFromTemplate } from "../tools/office-edit/pptx-template-master.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { designWarning, type DesignWarning } from "./design-warning.js";
import type { TemplateLayout } from "./design-system-office-catalog.js";

/**
 * One picture per layout of a template. A scratch copy of the template package
 * loses its slides and gets one slide per layout, each placeholder filled with
 * its own name, so a picture shows the layout's structure (positions, the
 * master's logo and background) and not sample content. The scratch deck goes
 * through the one Office renderer chain (`office-render.ts`) and the one PDF
 * rasterizer (`platform-services.ts`); `renderPackagePages` is that one path,
 * which the slide pictures of a sample deck
 * (`design-system-office-slide-pictures.ts`) share. Rendering is optional:
 * without an engine the import has no pictures and says so.
 */

/**
 * Long edge of a layout or slide picture: legible for a model reading
 * positions and comparing a component with its snippet, small enough to keep
 * a hundred of them per system cheap.
 * @provenance design
 */
export const REFERENCE_PICTURE_LONG_EDGE = 640;

/** Page images (1-based page → PNG bytes) of a rendered scratch deck; throws when it cannot render. */
export type RenderDeckPages = (
  deck: string,
  pages: number,
  workDir: string,
  /** Long edge of a page picture in pixels; the default suits a layout picture. */
  longEdge?: number
) => Promise<Map<number, Uint8Array>>;

export interface LayoutPictures {
  /** 0-based layout index → PNG. */
  pictures: Map<number, Uint8Array>;
  warning: DesignWarning | null;
}

const SLIDE_NAMESPACES =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';

/** A slide on `layout` whose placeholders show their own names. */
function layoutSlideXml(layout: TemplateLayout): string {
  const shapes = layout.placeholders.map((placeholder, index) => {
    const name = escapeXml(placeholder.name || placeholder.type);
    return (
      `<p:sp><p:nvSpPr><p:cNvPr id="${index + 2}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>` +
      `<p:nvPr><p:ph type="${escapeXml(placeholder.type)}" idx="${placeholder.idx}"/></p:nvPr></p:nvSpPr><p:spPr/>` +
      `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>${name}</a:t></a:r></a:p></p:txBody></p:sp>`
    );
  });
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld ${SLIDE_NAMESPACES}><p:cSld><p:spTree>` +
    '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>' +
    `${shapes.join("")}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
  );
}

/** The scratch deck: the template's masters and layouts with one slide per layout. */
async function layoutDeck(
  template: Uint8Array,
  layouts: readonly TemplateLayout[]
): Promise<Buffer> {
  const deck = await OoxmlPackage.open(template);
  emptyDeckFromTemplate(deck);
  for (const layout of layouts) appendSlide(deck, layoutSlideXml(layout), layout.part);
  return deck.toBuffer();
}

/** The default renderer: the Office chain to a PDF, the PDF rasterizer to one PNG per page. */
export const renderDeckPages: RenderDeckPages = async (
  deck,
  pages,
  workDir,
  longEdge = REFERENCE_PICTURE_LONG_EDGE
) => {
  const office = await renderOfficeToPdf(deck, { cacheDir: path.join(workDir, "pdf") });
  if (!office.ok) throw new Error(`no renderer here (tried: ${office.tried.join(", ")})`);
  const outDir = path.join(workDir, "pages");
  await mkdir(outDir, { recursive: true });
  const raster = await rasterizePdfPages(
    office.pdfPath,
    Array.from({ length: pages }, (_, index) => index + 1),
    { outDir, longEdge }
  );
  return new Map(
    await Promise.all(
      raster.pages.map(
        async (page): Promise<[number, Uint8Array]> => [
          page.page,
          new Uint8Array(await readFile(page.path))
        ]
      )
    )
  );
};

/**
 * The pages of a package, rendered in a scratch folder that is removed again;
 * throws when the renderer cannot run.
 */
export async function renderPackagePages(
  deck: Uint8Array,
  pages: number,
  render: RenderDeckPages = renderDeckPages,
  longEdge?: number
): Promise<Map<number, Uint8Array>> {
  const workDir = await mkdtemp(path.join(tmpdir(), "mokun-office-pages-"));
  try {
    const file = path.join(workDir, "deck.pptx");
    await writeFile(file, deck);
    return await render(file, pages, workDir, longEdge);
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch((error: unknown) =>
      noteSuppressedError("design-system-office.render-cleanup", error, "best-effort")
    );
  }
}

/** Render a picture per layout; a renderer that cannot run yields no pictures and a warning. */
export async function renderLayoutPictures(
  template: Uint8Array,
  layouts: readonly TemplateLayout[],
  render: RenderDeckPages = renderDeckPages
): Promise<LayoutPictures> {
  const pictures = new Map<number, Uint8Array>();
  if (layouts.length === 0) return { pictures, warning: null };
  try {
    const pages = await renderPackagePages(
      await layoutDeck(template, layouts),
      layouts.length,
      render
    );
    for (const [index] of layouts.entries()) {
      const png = pages.get(index + 1);
      if (png) pictures.set(index, png);
    }
    return {
      pictures,
      warning:
        pictures.size < layouts.length
          ? designWarning("layout_pictures_partial", {
              count: pictures.size,
              total: layouts.length
            })
          : null
    };
  } catch (error) {
    noteSuppressedError("design-system-office.render-layouts", error, "best-effort");
    return {
      pictures: new Map(),
      warning: designWarning("layout_pictures_failed", { detail: unknownErrorMessage(error) })
    };
  }
}
