/** Tolerant parsing of the model's evaluate / fill / click / keyboard arguments. */

import type {
  BrowserVerifyClick,
  BrowserVerifyEvaluate,
  BrowserVerifyFill,
  BrowserVerifyKeyboardAction
} from "./types.js";

export function parseEvaluateArgs(raw: unknown): BrowserVerifyEvaluate[] {
  if (!Array.isArray(raw)) return [];
  const items: BrowserVerifyEvaluate[] = [];
  for (const entry of raw) {
    if (typeof entry === "string" && entry.trim()) {
      items.push({ expression: entry.trim() });
      continue;
    }
    if (entry && typeof entry === "object") {
      const expression =
        typeof (entry as { expression?: unknown }).expression === "string"
          ? (entry as { expression: string }).expression.trim()
          : typeof (entry as { expr?: unknown }).expr === "string"
            ? (entry as { expr: string }).expr.trim()
            : "";
      if (!expression) continue;
      const label =
        typeof (entry as { label?: unknown }).label === "string"
          ? (entry as { label: string }).label.trim()
          : undefined;
      items.push(label ? { expression, label } : { expression });
    }
  }
  return items;
}

export function parseFillArgs(raw: unknown): BrowserVerifyFill[] {
  if (!Array.isArray(raw)) return [];
  const items: BrowserVerifyFill[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const selector = typeof record.selector === "string" ? record.selector.trim() : "";
    if (!selector) continue;
    const text =
      typeof record.text === "string"
        ? record.text
        : typeof record.value === "string"
          ? record.value
          : "";
    const description =
      typeof record.description === "string" ? record.description.trim() : undefined;
    const wait_after_ms =
      typeof record.wait_after_ms === "number"
        ? Math.max(0, Math.floor(record.wait_after_ms))
        : undefined;
    items.push({
      selector,
      text,
      ...(description ? { description } : {}),
      ...(wait_after_ms !== undefined ? { wait_after_ms } : {}),
      ...(record.clear === false ? { clear: false } : {})
    });
  }
  return items;
}

export function parseClickArgs(raw: unknown): BrowserVerifyClick[] {
  if (!Array.isArray(raw)) return [];
  const items: BrowserVerifyClick[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const selector =
      typeof (entry as { selector?: unknown }).selector === "string"
        ? (entry as { selector: string }).selector.trim()
        : "";
    if (!selector) continue;
    const description =
      typeof (entry as { description?: unknown }).description === "string"
        ? (entry as { description: string }).description.trim()
        : undefined;
    const wait_after_ms =
      typeof (entry as { wait_after_ms?: unknown }).wait_after_ms === "number"
        ? Math.max(0, Math.floor((entry as { wait_after_ms: number }).wait_after_ms))
        : undefined;
    items.push({
      selector,
      ...(description ? { description } : {}),
      ...(wait_after_ms !== undefined ? { wait_after_ms } : {})
    });
  }
  return items;
}

export function parseKeyboardArgs(raw: unknown): BrowserVerifyKeyboardAction[] {
  if (!Array.isArray(raw)) return [];
  const items: BrowserVerifyKeyboardAction[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const key = typeof record.key === "string" ? record.key.trim() : "";
    if (!key) continue;
    const description =
      typeof record.description === "string" ? record.description.trim() : undefined;
    items.push({
      key,
      ...(description ? { description } : {}),
      ...(typeof record.hold_ms === "number"
        ? { hold_ms: Math.max(0, Math.floor(record.hold_ms)) }
        : {}),
      ...(typeof record.wait_after_ms === "number"
        ? { wait_after_ms: Math.max(0, Math.floor(record.wait_after_ms)) }
        : {}),
      ...(Array.isArray(record.evaluate_after)
        ? { evaluate_after: parseEvaluateArgs(record.evaluate_after) }
        : {})
    });
  }
  return items;
}
