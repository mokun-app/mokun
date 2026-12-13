/**
 * Mermaid execution for the whole app session: the library loads once, is
 * configured only when the theme changes, and renders one diagram at a time
 * (`mermaid.render` is not re-entrant). Finished SVG is cached by
 * (source, theme) in a bounded LRU, so a block that remounts — scroll
 * recycling, a chat switch — shows its diagram at once. `securityLevel:
 * "strict"` is Mermaid's own gate; `sanitizeSvg` is the second.
 */

import { sanitizeSvg } from "../../../ui/markdown/html-sanitize.js";
import type { ThemeMode } from "../../../ui/theme/tokens.js";
import type { Size } from "./diagram-layout.js";
import { displaySvg, naturalSize } from "./diagram-svg.js";
import { diagramTheme } from "./diagram-theme.js";

export interface RenderedDiagram {
  /** Sanitized, root rewritten to fill a pixel-sized box (`displaySvg`). */
  svg: string;
  /** The viewBox size: the diagram at scale 1. */
  size: Size;
}

/** Rendered diagrams kept across remounts; a chat rarely holds more. @provenance cap */
const CACHE_LIMIT = 48;

const cache = new Map<string, RenderedDiagram>();
const inFlight = new Map<string, Promise<RenderedDiagram>>();
let mermaidApi: Promise<typeof import("mermaid").default> | null = null;
let configuredTheme: ThemeMode | null = null;
let queue: Promise<unknown> = Promise.resolve();
let idCounter = 0;

function cacheKey(code: string, mode: ThemeMode): string {
  return `${mode}\u0000${code}`;
}

/** A cached render, refreshed as most recently used; undefined when absent. */
export function cachedDiagram(code: string, mode: ThemeMode): RenderedDiagram | undefined {
  const key = cacheKey(code, mode);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
  }
  return hit;
}

function remember(key: string, diagram: RenderedDiagram): void {
  cache.delete(key);
  cache.set(key, diagram);
  for (const oldest of cache.keys()) {
    if (cache.size <= CACHE_LIMIT) break;
    cache.delete(oldest);
  }
}

function loadMermaid(): Promise<typeof import("mermaid").default> {
  mermaidApi ??= import("mermaid").then(
    (module) => module.default,
    (error: unknown) => {
      mermaidApi = null;
      throw error;
    }
  );
  return mermaidApi;
}

async function drawDiagram(code: string, mode: ThemeMode): Promise<RenderedDiagram> {
  const mermaid = await loadMermaid();
  if (configuredTheme !== mode) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      // Labels as SVG text: `sanitizeSvg` drops `foreignObject`, and SVG text
      // also keeps a PNG export from tainting its canvas.
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      // Mermaid 12 defaults to the ELK layout and the `neo` look (shadows, gradient
      // strokes, a different mind-map and sequence layout). The shared role mapping
      // in `diagramTheme` is designed for the classic look, and ELK is a 1.4 MB chunk.
      look: "classic",
      layout: "dagre",
      ...diagramTheme(mode)
    });
    configuredTheme = mode;
  }
  idCounter += 1;
  const { svg } = await mermaid.render(`mokun-mermaid-${idCounter}`, code);
  const clean = sanitizeSvg(svg);
  const size = naturalSize(clean);
  if (!size) throw new Error("diagram has no usable size");
  return { svg: displaySvg(clean), size };
}

/** Render (or fetch) a diagram. Rejects when Mermaid cannot draw the source. */
export function renderDiagram(code: string, mode: ThemeMode): Promise<RenderedDiagram> {
  const key = cacheKey(code, mode);
  const hit = cachedDiagram(code, mode);
  if (hit) return Promise.resolve(hit);
  const pending = inFlight.get(key);
  if (pending) return pending;
  const run = queue.then(() => drawDiagram(code, mode));
  queue = run.catch(() => undefined);
  const tracked = run.then(
    (diagram) => {
      inFlight.delete(key);
      remember(key, diagram);
      return diagram;
    },
    (error: unknown) => {
      inFlight.delete(key);
      throw error;
    }
  );
  inFlight.set(key, tracked);
  return tracked;
}
