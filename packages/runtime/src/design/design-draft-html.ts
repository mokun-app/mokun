/**
 * Structural repair of an HTML document the model is still writing, so the
 * draft view can render it: the cut-off tail is trimmed to a point the HTML
 * parser reads the way the finished page will, and the browser closes every
 * other open element itself at the end of input.
 *
 * Nothing here executes: a `<script>` that has not reached its end tag is
 * dropped whole, because a half-written program must never run. Scripts that
 * are complete run as they will in the finished page.
 */

/** Elements whose content is raw text: markup inside them is not markup. */
const RAW_TEXT_ELEMENTS: ReadonlySet<string> = new Set(["script", "style", "textarea", "title"]);

/** Index of the `>` that ends the tag opened at `start`, quotes respected; -1 when it is cut off. */
function tagEnd(html: string, start: number): number {
  let quote: string | null = null;
  let previousSignificant = "";
  for (let i = start + 1; i < html.length; i++) {
    const char = html[i]!;
    if (quote) {
      if (char === quote) quote = null;
      continue;
    }
    if ((char === '"' || char === "'") && previousSignificant === "=") {
      quote = char;
    } else if (char === ">") {
      return i;
    }
    if (!/\s/.test(char)) previousSignificant = char;
  }
  return -1;
}

/** Index just past the `</name>` that closes a raw-text element opened before `from`; -1 when absent or cut off. */
function rawTextEnd(
  html: string,
  from: number,
  name: string
): { start: number; end: number } | null {
  const closing = new RegExp(`</${name}(?=[\\s/>]|$)`, "gi");
  closing.lastIndex = from;
  const match = closing.exec(html);
  if (!match) return null;
  const gt = html.indexOf(">", match.index);
  return gt < 0 ? { start: match.index, end: -1 } : { start: match.index, end: gt + 1 };
}

/**
 * The partial document as a parser should see it: an unfinished tag, comment
 * or declaration at the end is cut, an unfinished `<script>` is dropped, and
 * any other raw-text element left open is closed.
 */
export function repairPartialHtml(partial: string): string {
  let at = 0;
  while (at < partial.length) {
    const lt = partial.indexOf("<", at);
    if (lt < 0) break;
    const next = partial[lt + 1];
    if (next === undefined) return partial.slice(0, lt);
    if (partial.startsWith("<!--", lt)) {
      const end = partial.indexOf("-->", lt + 4);
      if (end < 0) return partial.slice(0, lt);
      at = end + 3;
      continue;
    }
    if (next === "!" || next === "?" || next === "/") {
      const end = next === "/" ? tagEnd(partial, lt) : partial.indexOf(">", lt);
      if (end < 0) return partial.slice(0, lt);
      at = end + 1;
      continue;
    }
    if (!/[a-zA-Z]/.test(next)) {
      at = lt + 1;
      continue;
    }
    const end = tagEnd(partial, lt);
    if (end < 0) return partial.slice(0, lt);
    at = end + 1;
    const name = /^[a-zA-Z][a-zA-Z0-9-]*/.exec(partial.slice(lt + 1, end))?.[0]?.toLowerCase();
    if (!name || !RAW_TEXT_ELEMENTS.has(name)) continue;
    const closing = rawTextEnd(partial, at, name);
    if (closing && closing.end >= 0) {
      at = closing.end;
      continue;
    }
    if (name === "script") return partial.slice(0, lt);
    return `${partial.slice(0, closing?.start ?? partial.length)}</${name}>`;
  }
  return partial;
}

/** Text outside comments, so a page that is only comments so far does not count as content. */
function withoutComments(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, "");
}

/**
 * Whether the repaired draft shows something: a page still inside `<head>`
 * would only flash blank, so the first draft waits for the first element of
 * the body (or, for a fragment, the first tag).
 */
export function hasVisiblePartialContent(repaired: string): boolean {
  const html = withoutComments(repaired);
  const body = /<body\b[^>]*>/i.exec(html);
  if (body) return /\S/.test(html.slice(body.index + body[0].length));
  const headEnd = /<\/head\s*>/i.exec(html);
  if (headEnd) return /\S/.test(html.slice(headEnd.index + headEnd[0].length));
  if (/<(?:html|head)\b|<!doctype/i.test(html)) return false;
  return /<[a-zA-Z]/.test(html);
}
