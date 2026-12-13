import { pxText } from "./units.js";

/**
 * Bulleted paragraphs as nested `<ul>` / `<ol>` lists, the markup the editable
 * export reads bullets from: consecutive paragraphs of one level share a list,
 * a deeper level nests inside the item above it.
 */

export interface ListItem {
  level: number;
  tag: "ul" | "ol";
  /** `list-style-type`. */
  type: string;
  startAt?: number;
  /** Left margin of the paragraph in pixels (where its text starts). */
  margin: number;
  /** Declarations of the `li`. */
  style: string;
  /** The `li`'s slot attribute, last on its start tag so the text follows it directly. */
  slot: string;
  /** The paragraph's runs. */
  inner: string;
}

function listOpen(item: ListItem, parentMargin: number): string {
  const padding = Math.max(0, item.margin - parentMargin);
  const start =
    item.tag === "ol" && item.startAt && item.startAt > 1 ? ` start="${item.startAt}"` : "";
  return `<${item.tag}${start} style="margin:0;padding-left:${pxText(padding)};list-style-type:${item.type};list-style-position:outside">`;
}

const sameList = (a: ListItem, b: ListItem): boolean => a.tag === b.tag && a.type === b.type;

function renderLevel(
  items: readonly ListItem[],
  start: number,
  parentMargin: number
): { html: string; next: number } {
  const level = items[start]!.level;
  let html = "";
  let i = start;
  while (i < items.length && items[i]!.level >= level) {
    const first = items[i]!;
    html += listOpen(first, parentMargin);
    while (i < items.length && items[i]!.level === level && sameList(items[i]!, first)) {
      const item = items[i]!;
      html += `<li style="${item.style}"${item.slot}>${item.inner}`;
      i += 1;
      while (i < items.length && items[i]!.level > level) {
        const nested = renderLevel(items, i, item.margin);
        html += nested.html;
        i = nested.next;
      }
      html += "</li>";
    }
    html += `</${first.tag}>`;
  }
  return { html, next: i };
}

/** The markup of a run of consecutive bulleted paragraphs. */
export function renderList(items: readonly ListItem[]): string {
  let html = "";
  let i = 0;
  while (i < items.length) {
    const part = renderLevel(items, i, 0);
    html += part.html;
    i = part.next;
  }
  return html;
}
