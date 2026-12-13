/**
 * Rich copy of an answer: the clipboard gets `text/html` (Word, Outlook, Teams, Mail keep the
 * headings, lists and tables) and the markdown source as `text/plain` for plain targets. The HTML
 * comes from the transcript's own markdown pipeline (`react-markdown` + GFM, raw HTML stays
 * inert text) with neutral inline styling and named colors only: the recipient owns the
 * background, so the fragment stays readable on light and dark documents. Swift `ChatRichCopy`.
 */

import type { ComponentPropsWithoutRef, CSSProperties, JSX, ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { resolveMarkdownImage, resolveMarkdownLink } from "../../ui/markdown/markdown-parser.js";

/**
 * The styles are the pasted document's, not the app's chrome: plain CSS text for the recipient,
 * parsed into the style objects React serializes inline.
 */
function css(declarations: string): CSSProperties {
  return Object.fromEntries(
    declarations
      .split(";")
      .map((declaration) => declaration.split(":"))
      .filter((pair): pair is [string, string] => pair.length === 2)
      .map(([name, value]) => [
        name.trim().replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()),
        value.trim()
      ])
  );
}

const MONO = "font-family:ui-monospace,Consolas,monospace";
const RULE = "1px solid silver";
const BLOCK = "margin:0 0 0.6em 0";
const SIZES = [1.5, 1.3, 1.15, 1.05, 1, 1] as const;

const style = {
  block: css(BLOCK),
  list: css(`${BLOCK};padding-left:1.4em`),
  item: css("margin:0.2em 0"),
  quote: css(`${BLOCK};padding:0.1em 0 0.1em 0.9em;border-left:3px solid silver`),
  rule: css(`border:none;border-top:${RULE};margin:0.8em 0`),
  table: css("border-collapse:collapse;margin:0 0 0.8em 0"),
  cell: css(`border:${RULE};padding:5px 10px;text-align:left`),
  head: css(
    `border:${RULE};padding:5px 10px;text-align:left;background:whitesmoke;font-weight:600`
  ),
  pre: css(
    `${BLOCK};background:whitesmoke;border:${RULE};border-radius:8px;padding:10px 12px;white-space:pre-wrap;overflow-wrap:anywhere;${MONO};font-size:0.85em`
  ),
  blockCode: css(MONO),
  inlineCode: css(`${MONO};background:gainsboro;padding:0.1em 0.35em`),
  image: css("max-width:100%")
};

function heading(level: 1 | 2 | 3 | 4 | 5 | 6): (props: { children?: ReactNode }) => JSX.Element {
  const Tag = `h${level}` as const;
  const look = css(`font-size:${SIZES[level - 1]}em;font-weight:600;margin:0.8em 0 0.4em 0`);
  return ({ children }) => <Tag style={look}>{children}</Tag>;
}

type Html<T extends keyof JSX.IntrinsicElements> = ComponentPropsWithoutRef<T>;

const components: Components = {
  h1: heading(1),
  h2: heading(2),
  h3: heading(3),
  h4: heading(4),
  h5: heading(5),
  h6: heading(6),
  p: ({ children }: Html<"p">) => <p style={style.block}>{children}</p>,
  ul: ({ children }: Html<"ul">) => <ul style={style.list}>{children}</ul>,
  ol: ({ children, start }: Html<"ol">) => (
    <ol start={start} style={style.list}>
      {children}
    </ol>
  ),
  li: ({ children }: Html<"li">) => <li style={style.item}>{children}</li>,
  input: ({ checked }: Html<"input">) => <span>{checked ? "☑ " : "☐ "}</span>,
  blockquote: ({ children }: Html<"blockquote">) => (
    <blockquote style={style.quote}>{children}</blockquote>
  ),
  hr: () => <hr style={style.rule} />,
  table: ({ children }: Html<"table">) => <table style={style.table}>{children}</table>,
  th: ({ children }: Html<"th">) => <th style={style.head}>{children}</th>,
  td: ({ children }: Html<"td">) => <td style={style.cell}>{children}</td>,
  pre: ({ children }: Html<"pre">) => <pre style={style.pre}>{children}</pre>,
  code: ({ children, className }: Html<"code">) =>
    className ? (
      <code style={style.blockCode}>{children}</code>
    ) : (
      <code style={style.inlineCode}>{children}</code>
    ),
  a: ({ children, href }: Html<"a">) => {
    const target = resolveMarkdownLink(href);
    return target.kind === "link" ? <a href={target.href}>{children}</a> : <span>{children}</span>;
  },
  img: ({ src, alt }: Html<"img">) => {
    const image = resolveMarkdownImage(src);
    return image.kind === "remote" ? (
      <img src={image.href} alt={alt ?? ""} style={style.image} />
    ) : (
      <span>{alt ?? ""}</span>
    );
  }
};

/** The answer as a styled HTML fragment. */
export async function richCopyHtml(markdown: string): Promise<string> {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const body = renderToStaticMarkup(
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {markdown}
    </ReactMarkdown>
  );
  return `<div style="font-family:'Segoe UI',system-ui,sans-serif;font-size:14px;line-height:1.5">${body}</div>`;
}

/**
 * Writes HTML and plain text to the clipboard in one item; a clipboard without rich items
 * (no `ClipboardItem`) gets the plain text alone. Rejects when the write is refused.
 */
export async function writeRichClipboard(markdown: string): Promise<void> {
  const clipboard = navigator.clipboard;
  if (typeof ClipboardItem === "undefined" || typeof clipboard?.write !== "function") {
    await clipboard.writeText(markdown);
    return;
  }
  const html = await richCopyHtml(markdown);
  await clipboard.write([
    new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([markdown], { type: "text/plain" })
    })
  ]);
}
