import path from "node:path";

import { resolvePartPath } from "../tools/document/zip-read.js";
import { unescapeXml, type OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { rels } from "../tools/office-edit/pptx-template-master.js";
import type { TemplateStructure } from "./design-system-office-catalog.js";
import { SlugRegistry } from "./fig-slug.js";

/**
 * The pictures a template's masters and layouts carry (logos, background
 * images), kept as `assets/<owner>-<label>.<ext>`: the owner is `master-N` /
 * `layout-NN`, the label the picture's own shape name (else its description,
 * else the media part's name). A media part several layouts share is kept once,
 * under the first owner that references it. Vector EMF / WMF are kept and
 * flagged — a web page cannot show them. Small SVG pictures of the slides are the icon set
 * (`design-system-office-icons.ts`) and not repeated here; a master's or layout's
 * picture always stays an asset.
 */

export interface TemplateAsset {
  path: string;
  bytes: Uint8Array;
  owner: string;
  /** The package's media part the file was made from. */
  media: string;
  /** EMF / WMF: not displayable in HTML. */
  vector: boolean;
}

const VECTOR_EXTENSIONS = new Set(["emf", "wmf"]);
const BACKGROUND_LABEL = "background";

/** The label of the picture (or background) that embeds relationship `id` in a part. */
function labelFor(xml: string, id: string): string | null {
  const embeds = `r:embed="${id}"`;
  if (/<p:bg>[\s\S]*?<\/p:bg>/.exec(xml)?.[0].includes(embeds)) return BACKGROUND_LABEL;
  for (const [block] of xml.matchAll(/<p:pic\b[\s\S]*?<\/p:pic>/g)) {
    if (!block.includes(embeds)) continue;
    const tag = /<p:cNvPr\b[^>]*>/.exec(block)?.[0] ?? "";
    const text = (name: string) =>
      unescapeXml(new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? "").trim();
    return text("name") || text("descr") || null;
  }
  return null;
}

/** Each asset's media part → its file: what a slide converter links a master's or layout's picture by. */
export const assetMediaFiles = (assets: readonly TemplateAsset[]): Map<string, string> =>
  new Map(assets.map((asset) => [asset.media, asset.path]));

/** Images of the template's masters and layouts, masters first, in structure order. */
export function readTemplateAssets(
  pkg: OoxmlPackage,
  structure: TemplateStructure,
  /** Media parts another file already carries (the icon set). */
  skip: ReadonlySet<string> = new Set()
): TemplateAsset[] {
  const owners = [
    ...structure.masters.map((master, index) => ({
      part: master.part,
      owner: `master-${index + 1}`
    })),
    ...structure.layouts.map((layout, index) => ({
      part: layout.part,
      owner: `layout-${String(index + 1).padStart(2, "0")}`
    }))
  ];
  const names = new SlugRegistry();
  const seen = new Set<string>();
  const assets: TemplateAsset[] = [];
  for (const { part, owner } of owners) {
    const xml = pkg.text(part) ?? "";
    for (const rel of rels(pkg, part)) {
      if (rel.external || !rel.type.endsWith("/image")) continue;
      const media = resolvePartPath(part, rel.target);
      const bytes = pkg.bytes(media);
      if (!bytes || seen.has(media) || skip.has(media)) continue;
      seen.add(media);
      const extension = path.posix.extname(media).slice(1).toLowerCase();
      const label = labelFor(xml, rel.id) ?? path.posix.basename(media, `.${extension}`);
      assets.push({
        path: `assets/${names.take(`${owner} ${label}`, "asset")}.${extension}`,
        bytes,
        owner,
        media,
        vector: VECTOR_EXTENSIONS.has(extension)
      });
    }
  }
  return assets;
}
