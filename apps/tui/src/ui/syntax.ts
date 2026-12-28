/** Syntax colours of a code block: the desktop editor's, moved until they read on this ground. */

import type { SyntaxRun } from "../../../tauri-gui/src/features/editor/editor-highlight.js";

import { inSyntaxColor, isLight, knowsGround } from "./theme.js";

/** Blocks kept with their colours; a long chat draws the same ones again and again. @provenance cap */
const BLOCKS_KEPT = 200;
/** Longer blocks stay plain, since parsing holds up the drawing. @provenance cap */
const LONGEST_BLOCK = 20_000;

const blocks = new Map<string, SyntaxRun[] | null>();

function keep(key: string, runs: SyntaxRun[] | null): void {
  blocks.set(key, runs);
  if (blocks.size > BLOCKS_KEPT) blocks.delete(blocks.keys().next().value!);
}

/** Each line carries its own colours, so that a wrapped or cut one never bleeds into the next. */
function lines(runs: readonly SyntaxRun[]): string[] {
  const rows = [""];
  for (const { text, color, bold = false, italic = false } of runs) {
    text.split("\n").forEach((part, index) => {
      if (index) rows.push("");
      const shown = color ? inSyntaxColor(part, color, { bold, italic }) : part;
      rows[rows.length - 1] += shown;
    });
  }
  return rows;
}

/**
 * A block is plain the first time and coloured once its language is loaded; `redraw` is called
 * then.
 */
export function createHighlighter(
  redraw: () => void
): (code: string, language?: string) => string[] {
  // A block that is still being written keeps the colours of its earlier text meanwhile.
  let last: { code: string; key: string } | null = null;
  return (code, language) => {
    const plain = code.split("\n");
    if (!language || !knowsGround() || code.length > LONGEST_BLOCK) return plain;
    const mode = isLight() ? "light" : "dark";
    const key = `${mode} ${language} ${code}`;
    const known = blocks.get(key);
    if (known) {
      last = { code, key };
      return lines(known);
    }
    if (known === undefined) {
      keep(key, null);
      void import("../../../tauri-gui/src/features/editor/editor-highlight.js")
        .then((engine) => engine.highlightSnippet(code, language, mode))
        .then((runs) => {
          if (!runs) return;
          keep(key, runs);
          redraw();
        })
        .catch(() => {}); // The block stays plain.
    }
    const earlier = last && last.key === `${mode} ${language} ${last.code}` ? last : null;
    const colored = earlier && code.startsWith(earlier.code) && blocks.get(earlier.key);
    return colored ? lines([...colored, { text: code.slice(earlier.code.length) }]) : plain;
  };
}
