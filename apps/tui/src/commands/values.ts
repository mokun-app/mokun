/** Reading untyped runtime results. */

import { isRecord } from "../../../tauri-gui/src/domain/is-record.js";

export { isRecord };

export function records(value: unknown, key?: string): Record<string, unknown>[] {
  const list = key && isRecord(value) ? value[key] : value;
  return Array.isArray(list) ? list.filter(isRecord) : [];
}

export function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function when(value: unknown): string {
  if (typeof value !== "number" || !value) return "";
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}
