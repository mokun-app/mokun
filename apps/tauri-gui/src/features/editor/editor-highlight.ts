/**
 * Syntax runs for a code snippet outside the editor (the transcript's fenced
 * code blocks). Same language packs (lazy, code-split) and the same tag ->
 * color table as the workspace editor, so a block reads like the Mac
 * `CodeBlock` and the file it came from. Engine-internal: chat code imports
 * this module through a dynamic `import()` so no parser loads at startup.
 */

import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightTree, tagHighlighter, type Tag } from "@lezer/highlight";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { syntaxStyleSpecs } from "./editor-theme.js";

export interface SyntaxRun {
  text: string;
  color?: string | undefined;
  italic?: boolean | undefined;
  bold?: boolean | undefined;
}

/** Style per class name: colors are indexed (`c0`..) because they may hold spaces. */
function highlighterFor(mode: ThemeMode): {
  highlighter: ReturnType<typeof tagHighlighter>;
  colors: string[];
} {
  const colors: string[] = [];
  // `tagHighlighter` keeps one rule per tag; a stylesheet merges them, so do too.
  const merged = new Map<Tag, { color?: string; italic?: boolean; bold?: boolean }>();
  for (const spec of syntaxStyleSpecs(mode)) {
    for (const tag of Array.isArray(spec.tag) ? spec.tag : [spec.tag]) {
      const entry = merged.get(tag) ?? {};
      if (typeof spec.color === "string") entry.color = spec.color;
      if (spec.fontStyle === "italic") entry.italic = true;
      if (spec.fontWeight !== undefined && Number(spec.fontWeight) >= 600) entry.bold = true;
      merged.set(tag, entry);
    }
  }
  const highlighter = tagHighlighter(
    [...merged].map(([tag, entry]) => {
      const flags: string[] = [];
      if (entry.color !== undefined) flags.push(`c${colors.push(entry.color) - 1}`);
      if (entry.italic) flags.push("i");
      if (entry.bold) flags.push("b");
      return { tag, class: flags.length > 0 ? flags.join(" ") : "-" };
    })
  );
  return { highlighter, colors };
}

function describe(language: string): LanguageDescription | null {
  return (
    LanguageDescription.matchLanguageName(languages, language, true) ??
    LanguageDescription.matchFilename(languages, `x.${language.toLowerCase()}`)
  );
}

/** Colored runs covering `source` exactly, or null for an unknown language / failed load. */
export async function highlightSnippet(
  source: string,
  language: string,
  mode: ThemeMode
): Promise<SyntaxRun[] | null> {
  const description = describe(language);
  if (!description) return null;
  let support;
  try {
    support = await description.load();
  } catch {
    return null;
  }
  const tree = support.language.parser.parse(source);
  const runs: SyntaxRun[] = [];
  let at = 0;
  const plain = (to: number): void => {
    if (to > at) runs.push({ text: source.slice(at, to) });
    at = to;
  };
  const { highlighter, colors } = highlighterFor(mode);
  highlightTree(tree, highlighter, (from, to, classes) => {
    plain(from);
    const flags = classes.split(" ");
    // Later rules win, as in a style sheet: the last color class applies.
    const color = flags.filter((flag) => /^c\d+$/.test(flag)).pop();
    runs.push({
      text: source.slice(from, to),
      color: color === undefined ? undefined : colors[Number(color.slice(1))],
      italic: flags.includes("i"),
      bold: flags.includes("b")
    });
    at = to;
  });
  plain(source.length);
  return runs;
}
