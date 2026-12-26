/** The `slots` argument of `workspace_append`, the model-written text of a copy. */

import { strictJsonStructure } from "../../agent/dialect/tool-arg-text-keys.js";

/** `slots` as text by slot id (an object or its strict-JSON string; empty means none), or why it cannot be read. */
export function readAppendSlots(value: unknown): Record<string, string> | string {
  if (value === undefined || value === null || (typeof value === "string" && !value.trim())) {
    return {};
  }
  const record = typeof value === "string" ? strictJsonStructure(value) : value;
  if (typeof record !== "object" || record === null || Array.isArray(record)) {
    return 'workspace_append slots must be an object of slot id to text, e.g. {"t1": "Title"}.';
  }
  const slots: Record<string, string> = {};
  for (const [slot, entry] of Object.entries(record)) {
    if (typeof entry === "string") slots[slot] = entry;
    else if (typeof entry === "number" || typeof entry === "boolean") slots[slot] = String(entry);
    else return `workspace_append slots: "${slot}" must be text.`;
  }
  return slots;
}
