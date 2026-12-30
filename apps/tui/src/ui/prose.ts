/** Markdown as rows, with code blocks told apart from the text around them. */

import { Markdown, type MarkdownTheme } from "@earendil-works/pi-tui";

import type { Row } from "./rows.js";
import { markdownTheme, paint } from "./theme.js";

// pi-tui draws a code block as its two fence rows around the code and hands only these to the
// theme. A font code no text from the runtime can carry (`sanitize.ts`) marks them in its output.
const FENCE = "\u001b[11m";

// pi-tui writes the marks of a heading below the second level before its text, in a call of their own.
const HEADING_MARKS = /^#{3,6} $/;

const theme: MarkdownTheme = {
  ...markdownTheme,
  bold: (text) => (HEADING_MARKS.test(text) ? "" : markdownTheme.bold(text)),
  codeBlockIndent: "",
  codeBlockBorder: () => FENCE
};

const asIs = (text: string): string => text;
/** A thought stays behind the answer: its words keep their weight and lose the accent. */
const quietTheme: MarkdownTheme = {
  ...theme,
  heading: paint.bold,
  link: asIs,
  code: asIs,
  listBullet: asIs
};

/** Takes the fences out of drawn rows and marks what stands between them. */
export function codeRows(drawn: readonly string[]): Row[] {
  const rows: Row[] = [];
  let inside = false;
  for (const text of drawn) {
    if (!text.includes(FENCE)) {
      rows.push(inside ? { text, code: "line" } : { text });
      continue;
    }
    // A list item may open with the block; its bullet then keeps a row of its own.
    const before = text.slice(0, text.indexOf(FENCE));
    if (!inside && before.trim()) rows.push({ text: before });
    rows.push({ text: "", code: inside ? "bottom" : "top" });
    inside = !inside;
  }
  return rows;
}

const CODE = /(`+)[\s\S]*?\1/g;
// `$HOME/bin:$HOME/.local/bin`: a name or `{` right after the closing `$` makes it a shell variable.
const SHELL_VARIABLES = /\$[^$\n]+\$[A-Za-z_{(]/;

/** Whether `$…$` in this text stands for a formula, which is drawn without its dollar signs. */
const writesFormulas = (markdown: string): boolean =>
  !markdown.includes("$") || !SHELL_VARIABLES.test(markdown.replace(CODE, ""));

export type Highlight = NonNullable<MarkdownTheme["highlightCode"]>;

export class Prose {
  private readonly blocks = new Map<string, { formulas: boolean; markdown: Markdown }>();
  private readonly theme: MarkdownTheme;

  constructor(highlightCode?: Highlight) {
    this.theme = highlightCode ? { ...theme, highlightCode } : theme;
  }

  clear(): void {
    this.blocks.clear();
  }

  /** `key` names the text while it grows, so that only what changed is drawn again. */
  rows(key: string, markdown: string, width: number, quiet = false): Row[] {
    // A terminal without hyperlinks would print the whole address behind a local file's name.
    const text = markdown.replace(/\[([^\]]+)\]\((?:<file:\/\/[^>]*>|file:\/\/[^)]*)\)/g, "$1");
    const formulas = writesFormulas(text);
    let block = this.blocks.get(key);
    if (block?.formulas !== formulas) {
      const colors = quiet ? quietTheme : this.theme;
      const options = { renderLatex: formulas };
      block = { formulas, markdown: new Markdown(text, 0, 0, colors, undefined, options) };
      this.blocks.set(key, block);
    } else {
      block.markdown.setText(text);
    }
    const rows = codeRows(block.markdown.render(width));
    // Over the drawn rows, since pi-tui gives code and tables no default style.
    return quiet ? rows.map((row) => ({ ...row, text: paint.mutedBeneath(row.text) })) : rows;
  }
}

/** The rows where there is no room for a ground of the code's own, such as inside a box. */
export const flatRows = (rows: readonly Row[]): string[] =>
  rows.filter(({ code }) => code !== "top" && code !== "bottom").map(({ text }) => text);
