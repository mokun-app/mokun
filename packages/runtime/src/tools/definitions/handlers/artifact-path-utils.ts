import path from "node:path";

import { unicodeSlug } from "../../../utils/text-segmentation.js";
import { trimTrailing } from "../../../utils/text-utils.js";
const HTML_SAMPLE = "<!doctype html><html></html>";

function posixBasename(filePath: string): string {
  return path.posix.basename(trimTrailing(filePath.replace(/\\/g, "/"), "/"));
}

function hasFileExtension(filePath: string): boolean {
  return Boolean(path.posix.extname(posixBasename(filePath)));
}

function replaceFileExtension(filePath: string, ext: string): string {
  const normalized = trimTrailing(filePath, "/");
  const currentExt = path.posix.extname(posixBasename(normalized));
  if (!currentExt) return normalized;
  return `${normalized.slice(0, -currentExt.length)}${ext}`;
}

function looksLikeJson(sample: string): boolean {
  const trimmed = sample.trimStart();
  if (!/^[[{]/.test(trimmed)) return false;
  try {
    JSON.parse(sample);
    return true;
  } catch {
    return /^[[{][\s\S]*[\]}]\s*$/.test(trimmed.slice(0, 8_000));
  }
}

function looksLikeMarkdown(sample: string): boolean {
  if (/^---\r?\n/.test(sample)) return true;
  if (/^#{1,6}\s+\S/m.test(sample)) return true;
  if (/```[\s\S]*?```/.test(sample)) return true;
  if (/\[[^\]]+\]\([^)]+\)/.test(sample)) return true;
  if (/^(\s*[-*+]|\s*\d+\.)\s+\S/m.test(sample)) return true;
  return false;
}

/** Infer a durable artifact extension from file contents. */
export function inferArtifactExtensionFromContent(content: string): string {
  const sample = content.trimStart().slice(0, 8_000);
  if (!sample) return ".txt";

  if (/^<!doctype\s+html/i.test(sample) || /^<html[\s>]/i.test(sample)) return ".html";
  if (/^<svg[\s>]/i.test(sample) || (/^<\?xml/i.test(sample) && /<svg[\s>]/i.test(sample))) {
    return ".svg";
  }
  if (looksLikeJson(sample)) return ".json";
  if (looksLikeMarkdown(sample)) return ".md";
  if (/^<\?xml[\s>]/i.test(sample)) return ".xml";
  if (/^@import\s+/m.test(sample) || /^[\w.#\s*,>-]+\{/.test(sample)) return ".css";

  return ".txt";
}

/** The generic entry stem a read falls back from to the folder-named entry. */
const GENERIC_ENTRY_STEMS = new Set(["index"]);

/** How an artifact path picks its entry file when the folder already holds one. */
export interface ArtifactNamingOptions {
  /**
   * Whether a logical artifact path already exists. A folder whose `index.<ext>`
   * exists writes to it, and a new `index.<ext>` beside an existing folder-named
   * entry writes to that entry, so one artifact never forks into two files.
   */
  exists?: ((logicalPath: string) => boolean) | undefined;
  /**
   * A folder's entry is `index.<ext>`. Code-mode project files under
   * `artifacts/` are the user's layout (a static site needs `index.html`); only
   * chat deliverables name a folder's entry after the folder.
   */
  keepGenericEntry?: boolean | undefined;
}

/** A folder that can name its entry — not the artifacts root or a hidden `.mokun/` dir. */
function isNamingFolder(folder: string): boolean {
  return Boolean(folder) && folder.toLowerCase() !== "artifacts" && !folder.startsWith(".");
}

/** `artifacts/fitness-dashboard/index.html` → `artifacts/fitness-dashboard/fitness-dashboard.html`. */
function folderNamedTwin(filePath: string): string | null {
  const base = posixBasename(filePath);
  const ext = path.posix.extname(base);
  if (!ext || !GENERIC_ENTRY_STEMS.has(base.slice(0, -ext.length).toLowerCase())) return null;
  const dir = path.posix.dirname(filePath);
  const folder = dir === "." ? "" : posixBasename(dir);
  if (!isNamingFolder(folder)) return null;
  return `${dir}/${folder}${ext}`;
}

/** A new `index.<ext>` beside an existing folder-named entry edits that entry, never forks it. */
function existingTwin(filePath: string, options: ArtifactNamingOptions): string | undefined {
  const twin = folderNamedTwin(filePath);
  if (!twin || !options.exists || options.exists(filePath)) return undefined;
  return options.exists(twin) ? twin : undefined;
}

/**
 * Ensure artifact paths include a file extension. Extension-less paths are
 * artifact folders; their entry is named after the folder with an extension
 * inferred from content (`artifacts/trip/` → `artifacts/trip/trip.html`). A
 * path that names its file keeps that name: the file name is the model's (and
 * often the user's) choice, never the harness's.
 */
export function normalizeArtifactRequestedPath(
  requestedPath: string,
  content?: string,
  options: ArtifactNamingOptions = {}
): string {
  const raw = requestedPath.trim().replace(/\\/g, "/");
  if (!raw) return raw;
  if (hasFileExtension(raw)) {
    const normalized = trimTrailing(raw, "/");
    const ext = path.posix.extname(posixBasename(normalized)).toLowerCase();
    const inferredExt = inferArtifactExtensionFromContent(content ?? "");
    const named =
      inferredExt === ".html" && [".md", ".markdown", ".txt", ".text"].includes(ext)
        ? replaceFileExtension(normalized, ".html")
        : normalized;
    return existingTwin(named, options) ?? named;
  }

  const folder = trimTrailing(raw, "/");
  const generic = `${folder}/index${inferArtifactExtensionFromContent(content ?? "")}`;
  if (options.keepGenericEntry || options.exists?.(generic)) return generic;
  return folderNamedTwin(generic) ?? generic;
}

/** Force HTML artifact folder normalization for specialized HTML renderers. */
export function normalizeHtmlArtifactRequestedPath(
  requestedPath: string,
  options: ArtifactNamingOptions = {}
): string {
  const normalized = normalizeArtifactRequestedPath(requestedPath, HTML_SAMPLE, options);
  if (!normalized) return normalized;
  const ext = path.posix.extname(posixBasename(normalized)).toLowerCase();
  return ext && ![".html", ".htm"].includes(ext)
    ? replaceFileExtension(normalized, ".html")
    : normalized;
}

function slugifyArtifactName(value: string): string {
  return unicodeSlug(value.replace(/<[^>]+>/g, " "), "artifact", 60);
}

/**
 * Derive a durable artifact path when the model supplies content but forgets
 * `path`. Small local models routinely omit it; hard-failing the tool just
 * makes them re-plan and loop. We pick a slug from an explicit title, then the
 * content's <title>/<h1>/first markdown heading, falling back to "artifact",
 * and let {@link normalizeArtifactRequestedPath} append the inferred extension.
 */
export function deriveArtifactPathFromContent(
  content: string,
  title?: unknown,
  options: ArtifactNamingOptions = {}
): string {
  const explicitTitle = typeof title === "string" ? title.trim() : "";
  let candidate = explicitTitle;

  if (!candidate) {
    const titleMatch = content.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (titleMatch?.[1]) candidate = titleMatch[1];
  }
  if (!candidate) {
    const h1Match = content.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    if (h1Match?.[1]) candidate = h1Match[1];
  }
  if (!candidate) {
    const mdHeading = content.match(/^[^\S\n\r\u2028\u2029]*#{1,6}\s+(.+)$/m);
    if (mdHeading?.[1]) candidate = mdHeading[1];
  }

  const slug = slugifyArtifactName(candidate) || "artifact";
  return normalizeArtifactRequestedPath(slug, content, options);
}

/**
 * Entry files to try inside an artifact folder: the folder-named entry first,
 * then the legacy generic `index.*` written before entries were named.
 */
export function artifactFolderEntryCandidates(folderName: string): string[] {
  const named = isNamingFolder(folderName)
    ? [`${folderName}.html`, `${folderName}.md`, `${folderName}.txt`]
    : [];
  return [...named, "index.html", "index.md", "index.txt"];
}

/** Candidate read paths when callers omit extensions or name a generic entry. */
export function artifactReadPathCandidates(requestedPath: string): string[] {
  const raw = requestedPath.trim().replace(/\\/g, "/");
  if (!raw) return [raw];
  if (hasFileExtension(raw)) {
    const twin = folderNamedTwin(trimTrailing(raw, "/"));
    return twin ? [raw, twin] : [raw];
  }

  const stem = trimTrailing(raw, "/");
  return [
    raw,
    ...artifactFolderEntryCandidates(posixBasename(stem)).map((entry) => `${stem}/${entry}`),
    `${stem}.html`,
    `${stem}.md`,
    `${stem}.txt`
  ];
}

export function isArtifactsWorkspacePath(filePath: string): boolean {
  const normalized = filePath.trim().replace(/\\/g, "/");
  return normalized === "artifacts" || normalized.startsWith("artifacts/");
}
