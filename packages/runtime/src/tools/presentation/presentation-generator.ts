/**
 * presentation-generator.ts
 *
 * Renders a structured presentation spec into a .pptx file using PptxGenJS.
 *
 * Design goals:
 *  - The LLM describes the entire deck in one JSON call — no multi-step API.
 *  - Sensible defaults so a minimal spec still looks polished.
 *  - Rich enough to produce genuinely gorgeous slides: gradients, accent bars,
 *    icons (emoji), bullet lists, two-column layouts, image placeholders, charts.
 *  - Zero external fonts required — uses system-safe font stacks.
 */

import path from "node:path";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { normalizePresentationSpec } from "./presentation-spec-normalizer.js";
import { tryResolveGrantedReadPath, type WorkspaceGrant } from "../sandbox-roots.js";
import { normalizeHexColor } from "../document-writer.js";
import { auroraSpots, renderGlowBackdrop } from "./presentation-backdrop.js";
import {
  CONTENT_W,
  H,
  MARGIN,
  W,
  addFootnote,
  type PptxDeck,
  type SlideRenderContext
} from "./presentation-slide-primitives.js";
import { HERO_LAYOUTS, renderSlideLayout } from "./presentation-slide-renderers.js";
import {
  mixHex,
  resolvePresentationTheme,
  type ResolvedPresentationTheme
} from "./presentation-theme.js";

export type {
  BulletItem,
  ColumnContent,
  GeneratePresentationOptions,
  HexColor,
  PresentationSpec,
  PresentationTheme,
  PresentationThemePreset,
  SlideLayout,
  SlideSpec,
  SlideTableSpec
} from "./presentation-generator-types.js";
export {
  PRESENTATION_THEME_PRESETS,
  resolvePresentationTheme,
  resolvePresentationThemePreset
} from "./presentation-theme.js";

import type {
  GeneratePresentationOptions,
  PresentationSpec,
  SlideSpec
} from "./presentation-generator-types.js";
import { blankPptxDeck } from "../artifact/artifact-export-pptx.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const CONTENT_MASTER = "MOKUN_CONTENT";
const HERO_MASTER = "MOKUN_HERO";

/**
 * Two masters per deck carry the backdrop once (not per slide): content and
 * hero (cover / section / quote). Glow backdrops belong to dark glass decks.
 */
function defineDeckMasters(pptx: PptxDeck, theme: ResolvedPresentationTheme): void {
  const glow = theme.style === "midnight" && theme.dark;
  for (const [title, hero] of [
    [CONTENT_MASTER, false],
    [HERO_MASTER, true]
  ] as const) {
    pptx.defineSlideMaster({
      title,
      background: glow
        ? { data: renderGlowBackdrop(theme.background, auroraSpots(theme, hero)) }
        : { color: theme.background }
    });
  }
}

function imageMimeFromPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".gif") return "image/gif";
  if (ext === ".webp") return "image/webp";
  if (ext === ".svg") return "image/svg+xml";
  return "image/png";
}

/**
 * Local workspace images must not go to pptxgenjs as `file://` paths:
 * Chat Workspace lives under "Application Support" (spaces), and pptxgenjs
 * encodes those then `fs.open`s the encoded URL — ENOENT even when the file
 * exists. Embed bytes instead. HTTP(S) URLs stay as URLs.
 */
async function materializePresentationImage(
  imageUrl: string,
  workspaceRoot: string,
  grants: readonly WorkspaceGrant[] = []
): Promise<string | undefined> {
  const trimmed = imageUrl.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^image\/[a-zA-Z0-9.+-]+;base64,/i.test(trimmed)) return trimmed;
  let local = trimmed;
  if (local.startsWith("file:")) {
    try {
      local = fileURLToPath(local);
    } catch (error) {
      noteSuppressedError("presentation-generator.materializePresentationImage", error, "probe");
      return undefined;
    }
  }
  const abs = tryResolveGrantedReadPath(local, { workspaceRoot, grants });
  if (!abs) return undefined;
  try {
    const bytes = await readFile(abs);
    if (bytes.length < 32) return undefined;
    return `${imageMimeFromPath(abs)};base64,${bytes.toString("base64")}`;
  } catch (error) {
    noteSuppressedError("presentation-generator.materializePresentationImage-2", error, "probe");
    return undefined;
  }
}

/**
 * Resolve `spec.outputPath` when no pre-validated target is given. Decks
 * default under artifacts/ like every other deliverable; absolute paths and
 * traversal are rejected outright.
 */
function resolvePresentationOutput(
  spec: PresentationSpec,
  workspaceRoot: string
): { absPath: string; relPath: string; checkpointPath: string } {
  const safeName = spec.title.replace(/[^a-zA-Z0-9_\- ]/g, "").trim() || "presentation";
  const requested = (spec.outputPath ?? `artifacts/presentations/${safeName}.pptx`)
    .replace(/\\/g, "/")
    .replace(/^\.\//, "");
  if (path.posix.isAbsolute(requested) || requested.split("/").includes("..")) {
    throw new Error("outputPath must be a relative workspace path without '..'");
  }
  const relPath = requested.toLowerCase().endsWith(".pptx") ? requested : `${requested}.pptx`;
  const absPath = path.resolve(workspaceRoot, relPath);
  const relToRoot = path.relative(workspaceRoot, absPath);
  if (relToRoot.startsWith("..") || path.isAbsolute(relToRoot)) {
    throw new Error("outputPath escapes the workspace root");
  }
  return { absPath, relPath, checkpointPath: relPath };
}

/** What a slide carries beside its layout: rich body runs, free text boxes and links. */
function addSlideFreeContent(
  slide: ReturnType<PptxDeck["addSlide"]>,
  slideSpec: SlideSpec,
  theme: ResolvedPresentationTheme,
  accent: ResolvedPresentationTheme["accent"]
): void {
  if (slideSpec.bodyRuns && slideSpec.bodyRuns.length > 0 && !slideSpec.body) {
    slide.addText(
      slideSpec.bodyRuns.map((run) => ({
        text: run.text,
        options: {
          bold: run.bold,
          italic: run.italic,
          underline: run.underline ? { style: "sng" } : undefined,
          color: run.color ?? theme.textColor,
          fontSize: run.fontSize ?? 18,
          hyperlink: run.link ? { url: run.link } : undefined
        }
      })),
      {
        x: MARGIN,
        y: 2.2,
        w: CONTENT_W,
        h: 3.8,
        margin: 0,
        fontFace: theme.bodyFont,
        color: theme.textColor,
        valign: "top",
        lineSpacingMultiple: 1.2
      }
    );
  }
  for (const box of slideSpec.textBoxes ?? []) {
    slide.addText(box.text ?? "", {
      x: box.x,
      y: box.y,
      w: box.width,
      h: box.height,
      fontSize: box.fontSize ?? 16,
      bold: box.bold,
      color: box.color ?? theme.textColor,
      fontFace: theme.bodyFont,
      valign: "top",
      ...(box.link ? { hyperlink: { url: box.link } } : {})
    });
  }
  for (const link of slideSpec.links ?? []) {
    const hyperlink = link.url
      ? { url: link.url }
      : typeof link.targetSlide === "number"
        ? { slide: link.targetSlide }
        : undefined;
    if (!hyperlink) continue;
    slide.addText(link.text, {
      x: MARGIN,
      y: H - 0.9,
      w: 6,
      h: 0.28,
      margin: 0,
      fontSize: 12,
      color: accent,
      fontFace: theme.bodyFont,
      hyperlink
    });
  }
}

/** One slide: its layout, free text, links, number, footnote and speaker notes. */
async function renderSlide(
  pptx: PptxDeck,
  slideSpec: SlideSpec,
  spec: PresentationSpec,
  theme: ReturnType<typeof resolvePresentationTheme>,
  workspaceRoot: string,
  grants: NonNullable<GeneratePresentationOptions["grants"]>
): Promise<void> {
  const accent = slideSpec.accentOverride
    ? normalizeHexColor(slideSpec.accentOverride, theme.accent)
    : theme.accent;
  const hero = HERO_LAYOUTS.has(slideSpec.layout);
  const slide = pptx.addSlide({ masterName: hero ? HERO_MASTER : CONTENT_MASTER });
  if (slideSpec.background) {
    slide.background = { color: normalizeHexColor(slideSpec.background, theme.background) };
  }
  const ctx: SlideRenderContext = {
    theme,
    accent,
    deckTitle: spec.title,
    ...(spec.author ? { author: spec.author } : {}),
    ...(spec.company ? { company: spec.company } : {}),
    label: slideSpec.section?.trim() || spec.title
  };
  const { imageUrl: requestedImage, ...slideRest } = slideSpec;
  const imageUrl = requestedImage
    ? await materializePresentationImage(requestedImage, workspaceRoot, grants)
    : undefined;
  renderSlideLayout(slide, imageUrl ? { ...slideRest, imageUrl } : slideRest, ctx);
  // A studio section slide is an accent field: chrome text follows it.
  const onAccentField = theme.style === "studio" && slideSpec.layout === "section";
  const chromeColor = onAccentField ? mixHex(accent, theme.onAccent, 0.7) : theme.mutedColor;
  addSlideFreeContent(slide, slideSpec, theme, accent);
  if (spec.slideNumber) {
    slide.slideNumber = {
      x: W - MARGIN - 0.8,
      y: H - 0.52,
      w: 0.8,
      h: 0.26,
      align: "right",
      fontSize: 9,
      color: chromeColor,
      fontFace: theme.bodyFont
    };
  }
  if (slideSpec.footnote) addFootnote(slide, ctx, slideSpec.footnote, chromeColor);

  // Speaker notes
  if (slideSpec.notes) {
    slide.addNotes(slideSpec.notes);
  }
}

export async function generatePresentation(
  spec: PresentationSpec,
  workspaceRoot: string,
  options: GeneratePresentationOptions = {}
): Promise<{ outputPath: string; slideCount: number }> {
  spec = normalizePresentationSpec(spec);

  const pptx = await blankPptxDeck<PptxDeck>();
  // A named preset supplies the curated base palette/fonts; explicit `theme`
  // overrides are layered on top and normalized (models sometimes emit "#1A3C6E"
  // or CSS color names, which would corrupt the OOXML).
  const theme = resolvePresentationTheme(spec);

  // Presentation metadata
  pptx.author = spec.author ?? "Mokun";
  pptx.company = spec.company ?? "";
  pptx.title = spec.title;
  pptx.subject = spec.title;

  // Slide size: widescreen 16:9
  pptx.defineLayout({ name: "WIDE", width: W, height: H });
  pptx.layout = "WIDE";

  defineDeckMasters(pptx, theme);

  for (const slideSpec of spec.slides) {
    await renderSlide(pptx, slideSpec, spec, theme, workspaceRoot, options.grants ?? []);
  }

  const { absPath, relPath, checkpointPath } = options.output
    ? {
        absPath: options.output.abs,
        relPath: options.output.rel,
        checkpointPath: options.output.checkpointPath
      }
    : resolvePresentationOutput(spec, workspaceRoot);
  options.checkpointManager?.recordBeforeWrite(checkpointPath);
  await mkdir(path.dirname(absPath), { recursive: true });
  await pptx.writeFile({ fileName: absPath });
  const { applyPresentationOoxmlExtras } = await import("./presentation-ooxml-extras.js");
  await applyPresentationOoxmlExtras(
    absPath,
    { ...spec, theme: { headingFont: theme.headingFont, bodyFont: theme.bodyFont } },
    {
      bulletColors: spec.slides.map((slide) =>
        slide.accentOverride ? normalizeHexColor(slide.accentOverride, theme.accent) : theme.accent
      )
    }
  );

  return { outputPath: relPath, slideCount: spec.slides.length };
}
