/**
 * Disk sniffs for interactive web work: platform API markers (animation
 * frames, canvas / WebGL contexts) and the shape of the changed-file set.
 *
 * Capability contract (generalist harness): this and `verification-router`
 * decide when perf/behavioral checks apply — not genre words, identifier or
 * folder names. Craft guidance lives in `artifact-craft-policy.ts`.
 */

import path from "node:path";
import { noteSuppressedError } from "../utils/unknown-error.js";

const INTERACTIVE_CONTENT_RE =
  /requestAnimationFrame|getContext\s*\(\s*['"](?:2d|webgl)|OffscreenCanvas|WebGLRenderingContext/i;

export function looksLikeInteractiveWebSource(content: string): boolean {
  return INTERACTIVE_CONTENT_RE.test(content);
}

const VANILLA_HTML_RE = /\.html?$/i;
const VANILLA_JS_RE = /\.m?js$/i;
/** Static presentation surface — HTML/CSS without requiring interactive scripts. */
const PRESENTATION_WEB_RE = /\.(?:html?|css|scss|sass|less)$/i;

/**
 * Path-only sniff: HTML/CSS (and stylesheet dialects) changed. Icon/CSS-only
 * edits need web smoke even when the page has no `<script>` tags.
 */
export function looksLikePresentationWebChangedFiles(changedPaths: string[]): boolean {
  return changedPaths.some((p) => PRESENTATION_WEB_RE.test(p.replace(/\\/g, "/")));
}

/** Several script files make a browser-side tree; two suffice inside a source folder. */
function isMultiScriptJsTree(normalizedPaths: string[]): boolean {
  const jsCount = normalizedPaths.filter((p) => VANILLA_JS_RE.test(p)).length;
  if (
    jsCount >= 2 &&
    normalizedPaths.some((p) => /(?:^|\/)(?:js|scripts?|src|lib|public)\//.test(p))
  ) {
    return true;
  }
  return jsCount >= 3;
}

/**
 * Sync path-only sniff for todo gates (event bridge is sync).
 * Matches the cheap half of sniffVanillaWebWork — HTML or multi-script JS trees.
 */
export function looksLikeVanillaWebChangedFiles(changedPaths: string[]): boolean {
  const normalized = changedPaths.map((p) => p.replace(/\\/g, "/"));
  return normalized.some((p) => VANILLA_HTML_RE.test(p)) || isMultiScriptJsTree(normalized);
}

export async function sniffVanillaWebWork(
  workspaceRoot: string,
  changedPaths: string[],
  readFileFn: (absPath: string) => Promise<string>
): Promise<boolean> {
  const normalized = changedPaths.map((p) => p.replace(/\\/g, "/"));
  const htmlFiles = normalized.filter((p) => VANILLA_HTML_RE.test(p));
  if (htmlFiles.length > 0) {
    for (const rel of htmlFiles.slice(0, 4)) {
      try {
        const html = await readFileFn(path.join(workspaceRoot, rel));
        const scriptCount = (html.match(/<script\b/gi) ?? []).length;
        if (scriptCount > 0) return true;
      } catch (error) {
        noteSuppressedError("interactive-web-guidance.sniffVanillaWebWork", error, "probe");
      }
    }
  }

  return isMultiScriptJsTree(normalized);
}

export async function sniffInteractiveWebWork(
  workspaceRoot: string,
  changedPaths: string[],
  readFileFn: (absPath: string) => Promise<string>
): Promise<boolean> {
  const normalized = changedPaths.map((p) => p.replace(/\\/g, "/"));
  const candidates = normalized.filter((p) => /\.(?:html?|[cm]?[jt]sx?)$/.test(p)).slice(0, 16);

  for (const rel of candidates) {
    try {
      const content = await readFileFn(path.join(workspaceRoot, rel));
      if (looksLikeInteractiveWebSource(content)) return true;
    } catch (error) {
      // unreadable path — skip
      noteSuppressedError("interactive-web-guidance.sniffInteractiveWebWork", error, "probe");
    }
  }
  return false;
}
