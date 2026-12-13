import { asRecord } from "../../utils/unknown-record.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** The part of a search result that belongs to one file. */
export interface ListedFileBlock {
  path: string;
  text: string;
}

const LINK_FIELDS = ["fileLink", "path", "file"] as const;
// `path:line:` / `path:line:col:` heads of grep, rg and ast-grep output.
const HIT_HEAD_RE = /^(?:file:\/\/)?([^\s:][^:\n]*?):\d+(?::\d+)?:/;

function fromLink(value: string): string {
  return value.startsWith("file://") ? decodeURI(value.slice("file://".length)) : value;
}

/** Hit lines grouped under the file their head names; an indented line belongs to the hit above it. */
function blocksOfText(text: string, out: ListedFileBlock[]): void {
  let current: ListedFileBlock | undefined;
  for (const line of text.split("\n")) {
    const head = HIT_HEAD_RE.exec(line);
    if (head) {
      current = { path: head[1]!, text: line };
      out.push(current);
    } else if (current && /^\s/.test(line)) {
      current.text += `\n${line}`;
    } else {
      current = undefined;
    }
  }
}

function walk(node: unknown, out: ListedFileBlock[]): void {
  if (typeof node === "string") {
    if (node.includes("\n") || HIT_HEAD_RE.test(node)) blocksOfText(node, out);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) walk(item, out);
    return;
  }
  const record = asRecord(node);
  if (!record) return;
  const link = LINK_FIELDS.map((key) => record[key]).find(
    (value): value is string => typeof value === "string" && value !== ""
  );
  if (link) out.push({ path: fromLink(link), text: JSON.stringify(record) });
  else for (const value of Object.values(record)) walk(value, out);
}

/**
 * The files a search result lists, each with its own text, read from the
 * result's structure: a `path:line:` head per hit line, or a file field of a
 * JSON hit. Prose that merely mentions a path lists nothing.
 */
export function listedFileBlocks(content: string): ListedFileBlock[] {
  const out: ListedFileBlock[] = [];
  const trimmed = content.trimStart();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      walk(JSON.parse(content), out);
      return out;
    } catch (error) {
      noteSuppressedError("listed-file-blocks.parse", error, "probe");
    }
  }
  blocksOfText(content.replace(/\\/g, "/"), out);
  return out;
}

/** The text with every hit block under a path `denied` names removed. */
function withholdTextBlocks(
  text: string,
  denied: (path: string) => boolean
): { text: string; withheld: number } {
  const kept: string[] = [];
  let withheld = 0;
  let dropping = false;
  for (const line of text.split("\n")) {
    const head = HIT_HEAD_RE.exec(line.replace(/\\/g, "/"));
    if (head) {
      dropping = denied(head[1]!);
      if (dropping) withheld += 1;
    } else if (!(dropping && /^\s/.test(line))) {
      dropping = false;
    }
    if (!dropping) kept.push(line);
  }
  return { text: kept.join("\n"), withheld };
}

function withholdNode(
  node: unknown,
  denied: (path: string) => boolean,
  count: { withheld: number }
): unknown {
  if (typeof node === "string") {
    if (!node.includes("\n") && !HIT_HEAD_RE.test(node)) return node;
    const { text, withheld } = withholdTextBlocks(node, denied);
    count.withheld += withheld;
    return text;
  }
  if (Array.isArray(node)) return node.flatMap((item) => withholdItem(item, denied, count));
  const record = asRecord(node);
  if (!record) return node;
  return Object.fromEntries(
    Object.entries(record).flatMap(([key, value]) => {
      const kept = withholdItem(value, denied, count);
      return kept.length === 0 ? [] : [[key, kept[0]]];
    })
  );
}

/** A listed hit under a denied path vanishes; anything else is walked into. */
function withholdItem(
  item: unknown,
  denied: (path: string) => boolean,
  count: { withheld: number }
): unknown[] {
  const record = asRecord(item);
  const link = record
    ? LINK_FIELDS.map((key) => record[key]).find(
        (value): value is string => typeof value === "string" && value !== ""
      )
    : undefined;
  if (link) {
    if (!denied(fromLink(link))) return [item];
    count.withheld += 1;
    return [];
  }
  return [withholdNode(item, denied, count)];
}

/**
 * A search result without the hits under a path `denied` names, read from the same
 * structure `listedFileBlocks` reads (a JSON hit's file field, a `path:line:` head).
 * `withheld` counts the dropped hits; a result that lists nothing comes back as it was.
 */
export function withholdListedBlocks(
  content: string,
  denied: (path: string) => boolean
): { content: string; withheld: number } {
  const trimmed = content.trimStart();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const count = { withheld: 0 };
      const kept = withholdItem(JSON.parse(content), denied, count)[0];
      if (count.withheld === 0) return { content, withheld: 0 };
      return {
        content: JSON.stringify(kept ?? [], null, content.includes("\n  ") ? 2 : undefined),
        withheld: count.withheld
      };
    } catch (error) {
      noteSuppressedError("listed-file-blocks.withhold-parse", error, "probe");
    }
  }
  const { text, withheld } = withholdTextBlocks(content, denied);
  return withheld === 0 ? { content, withheld: 0 } : { content: text, withheld };
}
