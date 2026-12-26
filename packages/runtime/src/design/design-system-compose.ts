import { latinEquivalentCutIndex, latinEquivalentLength } from "../utils/text-segmentation.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { PROJECT_DESIGN_SYSTEM_DIR } from "./design-pack.js";
import { renderDesignTokens } from "./design-system-tokens-markdown.js";
import { safeRelativePath, README_FILE } from "./design-system-source-read.js";
import { MAX_DESIGN_SYSTEM_LATIN_CHARS } from "./project-design-system.js";

/** Composing a read source into a design system: its index, tokens, summary and swatches. */

export const INDEX_FILE = "design-system.json";
// @provenance design
const MAX_SWATCHES = 5;
/** Tooltip size, in Latin-character equivalents (dump size, not a window size). */
const MAX_SUMMARY_LATIN_CHARS = 240; // @provenance design
export const TOKENS_FILE = "tokens.json";

export const decode = (bytes: Uint8Array | undefined): string =>
  bytes ? new TextDecoder("utf-8").decode(bytes) : "";

export const dirOf = (rel: string): string =>
  rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
export const depthOf = (dir: string): number => (dir ? dir.split("/").length : 0);

/** The shallowest folder holding a `fileName` that `accept` takes (ties: path order). */
export function shallowestDirWith(
  files: Map<string, Uint8Array>,
  fileName: string,
  accept: (bytes: Uint8Array) => boolean = () => true
): string | null {
  const candidates = [...files.keys()]
    .filter((rel) => rel === fileName || rel.endsWith(`/${fileName}`))
    .sort((a, b) => depthOf(dirOf(a)) - depthOf(dirOf(b)) || a.localeCompare(b));
  const found = candidates.find((rel) => accept(files.get(rel)!));
  return found === undefined ? null : dirOf(found);
}

export function parseJson(bytes: Uint8Array | undefined, site: string): unknown {
  if (!bytes) return null;
  try {
    return JSON.parse(decode(bytes)) as unknown;
  } catch (error) {
    noteSuppressedError(site, error, "probe");
    return null;
  }
}

export function parseIndex(bytes: Uint8Array | undefined): Record<string, unknown> | null {
  const raw = parseJson(bytes, "design-system-import.parse-index");
  return isRecord(raw) && (raw.layout === "files" || isRecord(raw.docs)) ? raw : null;
}

export const parseTokens = (bytes: Uint8Array | undefined): unknown =>
  parseJson(bytes, "design-system-import.parse-tokens");

/** Files below `root`, re-keyed relative to it. */
export function subtree(files: Map<string, Uint8Array>, root: string): Map<string, Uint8Array> {
  if (!root) return files;
  const prefix = `${root}/`;
  return new Map(
    [...files].flatMap(([rel, bytes]) =>
      rel.startsWith(prefix) ? [[rel.slice(prefix.length), bytes] as const] : []
    )
  );
}

export function firstHeading(markdown: string): string | null {
  const line = markdown.split(/\r?\n/).find((entry) => /^#\s+\S/.test(entry));
  return line ? line.replace(/^#\s+/, "").trim() : null;
}

/** One line per top-level entry: a file by name, a folder with its file count. */
export function fileMap(files: Map<string, Uint8Array>): string {
  const top = new Map<string, number>();
  for (const rel of files.keys()) {
    const key = rel.includes("/") ? `${rel.split("/")[0]}/` : rel;
    top.set(key, (top.get(key) ?? 0) + 1);
  }
  return [...top]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, count]) =>
      name.endsWith("/") ? `- \`${name}\` — ${count} files` : `- \`${name}\``
    )
    .join("\n");
}

/** `#RRGGBB` of an opaque CSS color (hex, `rgb()` / `rgba()` at full alpha), else null. */
export function opaqueHexColor(value: string): string | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value.trim())?.[1];
  if (hex) {
    if (hex.length === 8 && hex.slice(6).toLowerCase() !== "ff") return null;
    const six = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
    return `#${six.slice(0, 6).toUpperCase()}`;
  }
  const rgb =
    /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*(?:[,/]\s*([\d.]+)(%?)\s*)?\)$/i.exec(
      value.trim()
    );
  if (!rgb) return null;
  if (rgb[4] !== undefined && Number(rgb[4]) !== (rgb[5] ? 100 : 1)) return null;
  const channels = [rgb[1], rgb[2], rgb[3]].map(Number);
  if (channels.some((channel) => channel > 255)) return null;
  return `#${channels
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

export const firstDistinct = (colors: Array<string | null>): string[] =>
  [...new Set(colors.filter((color): color is string => color !== null))].slice(0, MAX_SWATCHES);

/** Swatches from a list-shaped `tokens.json`: color tokens in order, the first theme's value. */
export function tokenSwatches(raw: unknown): string[] {
  const color = isRecord(raw) ? raw.color : null;
  if (!isRecord(color) || !Array.isArray(color.tokens)) return [];
  const theme: unknown = Array.isArray(color.themes) ? color.themes[0] : null;
  const themeId = isRecord(theme) && typeof theme.id === "string" ? theme.id : null;
  return firstDistinct(
    color.tokens.map((token) => {
      const value: unknown = isRecord(token) ? token.value : null;
      const picked = isRecord(value)
        ? themeId !== null && typeof value[themeId] === "string"
          ? value[themeId]
          : Object.values(value).find((entry) => typeof entry === "string")
        : value;
      return typeof picked === "string" ? opaqueHexColor(picked) : null;
    })
  );
}

/** Swatches from text: hex colors in the order they appear. */
export const markdownSwatches = (markdown: string): string[] =>
  firstDistinct([...markdown.matchAll(/#[0-9a-fA-F]{6}\b/g)].map(([hex]) => hex.toUpperCase()));

/** The first prose paragraph (no heading, list, table, quote, code or markup), flattened. */
export function firstParagraph(markdown: string): string {
  const body = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
  const block = body
    .split(/\r?\n\s*\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => entry && !/^(#|\||```|~~~|>|<|[-*+]\s|\d+[.)]\s|---)/.test(entry));
  if (!block) return "";
  const flat = block
    .replace(/\*\*|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const cut = latinEquivalentCutIndex(flat, MAX_SUMMARY_LATIN_CHARS);
  return cut < flat.length ? `${flat.slice(0, cut).trimEnd()}…` : flat;
}

export function composeFilesDesignSystem(
  files: Map<string, Uint8Array>,
  index: Record<string, unknown>,
  tokensRaw: unknown,
  fallbackTitle: string
): { markdown: string; title: string; summary: string; tokens: number } {
  const docs = isRecord(index.docs) ? index.docs : {};
  const declaredReadme =
    typeof docs.readme === "string"
      ? safeRelativePath(docs.readme.replace(/^project\//, ""))
      : null;
  const readme = decode(files.get(declaredReadme ?? README_FILE) ?? files.get(README_FILE)).trim();
  const tokensName =
    isRecord(tokensRaw) && typeof tokensRaw.name === "string" ? tokensRaw.name : "";
  const title =
    (typeof index.title === "string" && index.title.trim()) ||
    tokensName.trim() ||
    firstHeading(readme) ||
    fallbackTitle;

  let tokens = 0;
  const tail: string[] = [];
  const rendered = renderDesignTokens(tokensRaw);
  if (rendered) {
    tokens = rendered.count;
    tail.push("## Tokens", "", rendered.markdown);
  }
  const components = [
    ...new Set(
      [...files.keys()].flatMap((rel) => {
        const match = /^components\/([^/]+)\/README\.md$/.exec(rel);
        return match ? [match[1]!] : [];
      })
    )
  ].sort((a, b) => a.localeCompare(b));
  if (components.length > 0) {
    tail.push(
      ...(tail.length ? [""] : []),
      "## Components",
      "",
      ...components.map((name) => `- ${name} — \`components/${name}/README.md\``)
    );
  }
  tail.push(...(tail.length ? [""] : []), "## Files", "", fileMap(files));

  const head = firstHeading(readme) ? "" : `# ${title}\n\n`;
  const tailText = tail.join("\n");
  const readmeBudget =
    MAX_DESIGN_SYSTEM_LATIN_CHARS - latinEquivalentLength(head) - latinEquivalentLength(tailText);
  const cut = readmeBudget > 0 ? latinEquivalentCutIndex(readme, readmeBudget) : 0;
  const body = cut < readme.length ? `${readme.slice(0, cut).trimEnd()}\n\n…` : readme;
  return {
    markdown: `${head}${body ? `${body}\n\n` : ""}${tailText}\n`,
    title,
    summary: firstParagraph(readme),
    tokens
  };
}

/**
 * The files kept beside a Markdown entry. A folder already in Mokun's own
 * layout (`DESIGN.md` + `design-system/`, e.g. a design-system project's
 * artifact) imports as that layout: its `design-system/` folder IS the files,
 * so pages beside it (a specimen `index.html`) stay out and nothing nests as
 * `design-system/design-system/`. The entry itself is never kept twice.
 */
export function mokunLayoutFiles(
  kept: Map<string, Uint8Array>,
  entryName: string
): Map<string, Uint8Array> {
  const nested = subtree(kept, PROJECT_DESIGN_SYSTEM_DIR);
  if (nested.size > 0) return nested;
  return new Map([...kept].filter(([rel]) => rel !== entryName));
}
