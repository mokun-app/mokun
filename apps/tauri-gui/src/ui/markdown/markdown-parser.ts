/**
 * Markdown AST boundary: pure policy around the renderer.
 *
 * Raw HTML is never parsed (no `rehype-raw` — generated markup stays inert
 * text). Link safety reuses `safe-link-policy.ts` (no second allowlist).
 * Remote images follow the Swift product policy (`MarkdownImages.swift`):
 * http(s) loads directly, anything else falls back. Diagram (`mermaid`) and
 * math content is classified but not executed here — execution reuses the
 * repository's Mermaid/KaTeX asset bundler
 * (`scripts/bundle-web-preview-assets.sh`) inside an isolated preview
 * boundary in a later slice (SVG-in-main-DOM needs that review first).
 * Footnotes follow Swift `MarkdownFootnotes.swift` (`extractFootnotes`).
 */

import { safeExternalHref } from "./safe-link-policy.js";

export type LinkResolution = { kind: "link"; href: string } | { kind: "text" };

/** Resolve a markdown link destination: unsafe schemes unwrap to plain text. */
export function resolveMarkdownLink(url: unknown): LinkResolution {
  const href = safeExternalHref(url);
  return href === null ? { kind: "text" } : { kind: "link", href };
}

export type ImageResolution = { kind: "remote"; href: string } | { kind: "fallback" };

/** Remote images load; local paths and unsafe schemes get the fallback block. */
export function resolveMarkdownImage(url: unknown): ImageResolution {
  const href = safeExternalHref(url);
  return href === null ? { kind: "fallback" } : { kind: "remote", href };
}

export type CodeBlockKind = "code" | "diagram" | "math" | "html";

/** Extract the fenced language from a `language-*` class list. */
export function codeLanguage(className: string | undefined): string | null {
  if (!className) return null;
  const match = /(?:^|\s)language-([\w+-]+)/.exec(className);
  return match?.[1] ?? null;
}

const DIAGRAM_LANGUAGES: ReadonlySet<string> = new Set(["mermaid"]);
const MATH_LANGUAGES: ReadonlySet<string> = new Set(["math", "tex", "latex", "katex"]);
const HTML_LANGUAGES: ReadonlySet<string> = new Set(["html", "htm"]);

/** Classify a fenced block for the markdown renderer. */
export function classifyCodeBlock(language: string | null): CodeBlockKind {
  if (language && DIAGRAM_LANGUAGES.has(language.toLowerCase())) return "diagram";
  if (language && MATH_LANGUAGES.has(language.toLowerCase())) return "math";
  if (language && HTML_LANGUAGES.has(language.toLowerCase())) return "html";
  return "code";
}

/** Swift `MarkdownText.Footnote`: definitions numbered in document order. */
export interface MarkdownFootnote {
  id: string;
  number: number;
  text: string;
}

interface FenceRun {
  marker: "`" | "~";
  length: number;
  info: string;
  isBare: boolean;
}

/** CommonMark fence line: ≤ 3 spaces indent, then ≥ 3 backticks or tildes. */
function fenceRun(line: string): FenceRun | null {
  const match = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match) return null;
  const run = match[2] ?? "";
  const info = match[3] ?? "";
  return {
    marker: run[0] === "~" ? "~" : "`",
    length: run.length,
    info,
    isBare: info.trim().length === 0
  };
}

interface OpenFence {
  marker: "`" | "~";
  length: number;
}

/** The open code fence after a fence line: closed, opened, or as it was. */
function afterFenceLine(open: OpenFence | null, fence: FenceRun): OpenFence | null {
  if (open) {
    const closes = fence.marker === open.marker && fence.length >= open.length && fence.isBare;
    return closes ? null : open;
  }
  if (fence.marker === "`" && fence.info.includes("`")) return null;
  return { marker: fence.marker, length: fence.length };
}

function mathFence(tex: string): string[] {
  const longest = Math.max(2, ...[...tex.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = "`".repeat(longest + 1);
  return ["", `${fence}math`, tex, fence, ""];
}

/**
 * Swift `MarkdownParser` display math: outside fenced code, a `$$ … $$` line
 * and a block between two `$$` lines become a `math` fence, which the
 * renderer already draws. A block that never closes stays as written.
 */
export function fenceDisplayMath(input: string): string {
  if (!input.includes("$$")) return input;
  const out: string[] = [];
  let openFence: OpenFence | null = null;
  let math: string[] | null = null;
  for (const line of input.split("\n")) {
    const trimmed = line.trim();
    if (math) {
      math.push(line);
      if (!trimmed.endsWith("$$")) continue;
      const inner = math.slice(1, -1);
      if (trimmed !== "$$") inner.push(trimmed.slice(0, -2));
      out.push(...mathFence(inner.join("\n").trim()));
      math = null;
      continue;
    }
    const fence = fenceRun(line);
    if (fence) openFence = afterFenceLine(openFence, fence);
    if (fence || openFence) out.push(line);
    else if (trimmed === "$$") math = [line];
    else if (trimmed.length > 4 && trimmed.startsWith("$$") && trimmed.endsWith("$$")) {
      out.push(...mathFence(trimmed.slice(2, -2).trim()));
    } else out.push(line);
  }
  if (math) out.push(...math);
  return out.join("\n");
}

const FOOTNOTE_DEFINITION = /^\[\^([^\]]+)\]:\s*(.+)$/;
const SUPERSCRIPT_DIGITS = ["⁰", "¹", "²", "³", "⁴", "⁵", "⁶", "⁷", "⁸", "⁹"];

function superscriptNumber(value: number): string {
  return String(value)
    .split("")
    .map((digit) => SUPERSCRIPT_DIGITS[Number(digit)] ?? digit)
    .join("");
}

function replaceReferences(segment: string, footnotes: readonly MarkdownFootnote[]): string {
  // Odd `-split parts are inline code: references there stay literal.
  return segment
    .split("`")
    .map((part, index) =>
      index % 2 === 0
        ? footnotes.reduce(
            (acc, note) => acc.split(`[^${note.id}]`).join(superscriptNumber(note.number)),
            part
          )
        : part
    )
    .join("`");
}

/**
 * Swift `MarkdownText.extractFootnotes`: `[^id]: text` lines (outside fenced
 * code) become a trailing footnotes block and `[^id]` references become
 * superscript numbers outside code. Without definitions the text is
 * returned unchanged (so GFM never sees a half-extracted footnote).
 */
export function extractFootnotes(input: string): { body: string; footnotes: MarkdownFootnote[] } {
  if (!input.includes("[^")) return { body: input, footnotes: [] };
  const bodyLines: string[] = [];
  const definitions: Array<{ id: string; text: string }> = [];
  let openFence: OpenFence | null = null;
  for (const line of input.split("\n")) {
    const fence = fenceRun(line);
    if (fence) {
      openFence = afterFenceLine(openFence, fence);
      bodyLines.push(line);
      continue;
    }
    const match =
      openFence === null && line.startsWith("[^") ? FOOTNOTE_DEFINITION.exec(line) : null;
    if (match) definitions.push({ id: match[1] ?? "", text: match[2] ?? "" });
    else bodyLines.push(line);
  }
  if (definitions.length === 0) return { body: input, footnotes: [] };
  const footnotes = definitions.map((item, index) => ({ ...item, number: index + 1 }));
  const body = bodyLines
    .join("\n")
    .split("```")
    .map((part, index) => (index % 2 === 0 ? replaceReferences(part, footnotes) : part))
    .join("```");
  return { body, footnotes };
}
