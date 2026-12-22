/**
 * Element blocks of a component file (`<script …>…</script>` in Svelte and Vue).
 *
 * A lazy `/<script[^>]*>[\s\S]*?<\/script>/g` rescans the rest of the file from
 * every opening tag that never closes, so a file of repeated `<script` takes
 * quadratic time. Here a search that fails is not repeated: once no `>` follows
 * a position, no later opening tag can end either, and once no closing tag of a
 * name follows, no later block of that name can close.
 */

export interface MarkupBlock {
  /** Element name, lower case. */
  tag: string;
  /** Text between the name and the `>` of the opening tag (leading space included). */
  attrs: string;
  content: string;
  /** Offset of the opening `<`. */
  index: number;
  /** Offset of the first content character. */
  contentStart: number;
  /** Offset just past the closing tag. */
  end: number;
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Every `<tag …>…</tag>` block for the given element names, in source order.
 * Names match in any case; a closing tag may carry white space before its `>`.
 */
export function findMarkupBlocks(source: string, tags: readonly string[]): MarkupBlock[] {
  const names = [...new Set(tags.map((tag) => tag.toLowerCase()))];
  const open = new RegExp(`<(${names.map(escapeRegExp).join('|')})(?=[\\s>])`, 'gi');
  const closers = new Map(names.map((name) => [name, new RegExp(`</${escapeRegExp(name)}\\s*>`, 'gi')]));
  const unclosed = new Set<string>();
  const blocks: MarkupBlock[] = [];
  let from = 0;
  while (unclosed.size < names.length) {
    open.lastIndex = from;
    const start = open.exec(source);
    if (!start) break;
    from = open.lastIndex;
    const tag = start[1]!.toLowerCase();
    if (unclosed.has(tag)) continue;
    const gt = source.indexOf('>', from);
    if (gt < 0) break;
    const close = closers.get(tag)!;
    close.lastIndex = gt + 1;
    const closing = close.exec(source);
    if (!closing) {
      unclosed.add(tag);
      continue;
    }
    blocks.push({
      tag,
      attrs: source.slice(from, gt),
      content: source.slice(gt + 1, closing.index),
      index: start.index,
      contentStart: gt + 1,
      end: close.lastIndex,
    });
    from = close.lastIndex;
  }
  return blocks;
}

/** Number of line breaks in `source` before `offset`. */
export function lineBreaksBefore(source: string, offset: number, from = 0): number {
  let count = 0;
  for (let at = source.indexOf('\n', from); at >= 0 && at < offset; at = source.indexOf('\n', at + 1)) count++;
  return count;
}

/** 0-based line ranges `[first, last]` the given blocks cover. */
export function blockLineRanges(source: string, blocks: readonly MarkupBlock[]): Array<[number, number]> {
  return blocks.map((block) => {
    const first = lineBreaksBefore(source, block.index);
    return [first, first + lineBreaksBefore(source, block.end, block.index)];
  });
}
