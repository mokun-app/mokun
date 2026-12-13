/**
 * Flow collections (`[a, b]`, `{k: v}`) for the YAML subset (`yaml-subset.ts`).
 *
 * Splitting is quote- and paren-aware: `[Bash(git add, git commit), "a, b"]`
 * has two items. Plain items keep their text; quoted items are unescaped.
 */

import type { YamlNode } from "./yaml-subset.js";
import { findClosingQuote, unescapeDoubleQuoted } from "./yaml-subset-scalars.js";

/** Index of the bracket closing the collection that opens `text`, or -1. */
export function scanFlowEnd(text: string): number {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '"' || ch === "'") {
      const end = findClosingQuote(text, i);
      if (end < 0) return -1;
      i = end;
      continue;
    }
    if (ch === "[" || ch === "{") depth++;
    else if (ch === "]" || ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

class FlowReader {
  i = 0;
  constructor(private readonly s: string) {}

  private skipWs(): void {
    while (this.i < this.s.length && /\s/.test(this.s[this.i]!)) this.i++;
  }

  value(stopAtColon: boolean): YamlNode {
    this.skipWs();
    const ch = this.s[this.i];
    if (ch === "[") return this.seq();
    if (ch === "{") return this.map();
    if (ch === '"' || ch === "'") return this.quoted();
    return this.plain(stopAtColon);
  }

  private seq(): YamlNode {
    this.i++; // [
    const items: YamlNode[] = [];
    while (this.i < this.s.length) {
      this.skipWs();
      const ch = this.s[this.i];
      if (ch === "]") {
        this.i++;
        break;
      }
      if (ch === ",") {
        this.i++;
        continue;
      }
      const start = this.i;
      const item = this.value(false);
      if (!(item.kind === "scalar" && item.style === "plain" && item.value === ""))
        items.push(item);
      if (this.i === start) this.i++;
    }
    return { kind: "seq", items };
  }

  private map(): YamlNode {
    this.i++; // {
    const entries = new Map<string, YamlNode>();
    while (this.i < this.s.length) {
      this.skipWs();
      const ch = this.s[this.i];
      if (ch === "}") {
        this.i++;
        break;
      }
      if (ch === ",") {
        this.i++;
        continue;
      }
      const start = this.i;
      const keyNode = this.value(true);
      this.skipWs();
      let value: YamlNode = { kind: "null" };
      if (this.s[this.i] === ":") {
        this.i++;
        value = this.value(false);
      }
      const key = keyNode.kind === "scalar" ? keyNode.value : "";
      if (key) entries.set(key, value);
      if (this.i === start) this.i++;
    }
    return { kind: "map", entries };
  }

  private quoted(): YamlNode {
    const end = findClosingQuote(this.s, this.i);
    const stop = end < 0 ? this.s.length : end;
    const inner = this.s.slice(this.i + 1, stop);
    const double = this.s[this.i] === '"';
    this.i = stop + 1;
    return {
      kind: "scalar",
      value: double ? unescapeDoubleQuoted(inner) : inner.replace(/''/g, "'"),
      style: double ? "double" : "single"
    };
  }

  private plain(stopAtColon: boolean): YamlNode {
    let depth = 0;
    const start = this.i;
    for (; this.i < this.s.length; this.i++) {
      const ch = this.s[this.i]!;
      if (ch === "(") depth++;
      else if (ch === ")") depth = Math.max(0, depth - 1);
      if (depth > 0) continue;
      if (ch === "," || ch === "]" || ch === "}") break;
      if (stopAtColon && ch === ":" && /[\s,}]|^$/.test(this.s[this.i + 1] ?? "")) break;
    }
    return { kind: "scalar", value: this.s.slice(start, this.i).trim(), style: "plain" };
  }
}

/** Parse one flow collection (`[…]` or `{…}`); tolerant of a missing close bracket. */
export function parseFlowCollection(text: string): YamlNode {
  return new FlowReader(text).value(false);
}
