/** A runtime answer without a view of its own, as labelled lines a person can read. */

import { isRecord } from "../../../tauri-gui/src/domain/is-record.js";

import { wrap } from "./lines.js";
import { paint } from "./theme.js";

/** `lastUsedAt` → `Last used at`; a name that is no identifier, such as a path, stays. */
export function factLabel(key: string): string {
  if (!/^[a-z][A-Za-z0-9]*(?:_[a-z0-9]+)*$/.test(key)) return key;
  const words = key
    .replace(/_/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .split(" ")
    .map((word) => (/^[A-Z0-9]{2,}$/.test(word) ? word : word.toLowerCase()))
    .join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined || value === "") return true;
  if (Array.isArray(value)) return value.length === 0;
  return isRecord(value) && Object.values(value).every(isEmpty);
}

function word(key: string, value: unknown): string {
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number" && /(?:At|Ms)$/.test(key) && value > Date.UTC(2000, 0)) {
    return new Date(value).toLocaleString();
  }
  return String(value);
}

function entry(key: string, value: unknown, width: number, indent: string): string[] {
  const label = `${factLabel(key)}: `;
  if (Array.isArray(value) && !value.some((item) => isRecord(item) || Array.isArray(item))) {
    return wrap(paint.muted(label) + value.map((item) => word("", item)).join(", "), width, indent);
  }
  if (isRecord(value) || Array.isArray(value)) {
    return [
      ...wrap(paint.bold(factLabel(key)), width, indent),
      ...facts(value, width, `${indent}  `)
    ];
  }
  const text = word(key, value);
  if (!text.includes("\n")) return wrap(paint.muted(label) + text, width, indent);
  return [...wrap(paint.muted(label), width, indent), ...wrap(text, width, `${indent}  `)];
}

/** Empty values are left out: what is not set says nothing here. */
export function facts(value: unknown, width: number, indent = ""): string[] {
  if (Array.isArray(value)) {
    const items = value.filter((item) => !isEmpty(item));
    return items.flatMap((item, index) => [
      ...(index && isRecord(item) ? [""] : []),
      ...facts(item, width, indent)
    ]);
  }
  if (!isRecord(value)) return wrap(word("", value), width, indent);
  return Object.entries(value)
    .filter(([key, item]) => !isEmpty(item) && key !== "success")
    .flatMap(([key, item]) => entry(key, item, width, indent));
}

/** As `facts`, with a sentence where there is nothing to list. */
export function factsOr(empty: string, value: unknown): (width: number) => string[] {
  return (width) => {
    const lines = isEmpty(value) ? [] : facts(value, width);
    return lines.length ? lines : [empty];
  };
}
