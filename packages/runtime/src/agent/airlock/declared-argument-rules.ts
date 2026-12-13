import { asStringArray } from "../../tools/definitions/handlers/tool-arg-utils.js";
import {
  TOOL_OPEN_FILTER_KEYS,
  TOOL_PLURAL_TWINS,
  TOOL_RETIRED_VALUES
} from "../../tools/tool-arg-targets.js";
import { isRecord } from "../../utils/unknown-record.js";

/**
 * Argument rules a tool declares in `tool-arg-targets.ts`, applied in one place
 * so no handler re-reads its twin keys or re-validates its filters:
 *
 * - a scalar named beside its plural twin (`query` + `queries`) is folded into
 *   the list, so nothing the call asked for is silently left out;
 * - a retired enum value is read as the value that replaced it;
 * - an optional filter whose enum value does not exist is dropped with a loss
 *   note, so the call answers instead of being refused for a filter.
 *
 * Mutates `value` (the airlock's own clone) and returns the notes.
 */
export function applyDeclaredArgumentRules(
  toolName: string,
  value: Record<string, unknown>,
  schema: Record<string, unknown> | undefined
): string[] {
  return [
    ...mapRetiredValues(toolName, value),
    ...foldScalarIntoTwin(toolName, value),
    ...dropUnknownFilterValues(toolName, value, schema)
  ];
}

function mapRetiredValues(toolName: string, value: Record<string, unknown>): string[] {
  const notes: string[] = [];
  for (const [key, retired] of Object.entries(TOOL_RETIRED_VALUES[toolName] ?? {})) {
    const current = value[key];
    if (typeof current !== "string" || !Object.hasOwn(retired, current)) continue;
    value[key] = retired[current];
    notes.push(`map_retired_value:/${key}`);
  }
  return notes;
}

function foldScalarIntoTwin(toolName: string, value: Record<string, unknown>): string[] {
  const notes: string[] = [];
  for (const [scalar, plural] of Object.entries(TOOL_PLURAL_TWINS[toolName] ?? {})) {
    const single = value[scalar];
    if (typeof single !== "string" || !single.trim()) continue;
    if (!Array.isArray(value[plural])) continue;
    const merged = asStringArray(value[plural], Number.MAX_SAFE_INTEGER);
    value[plural] = [...new Set([single.trim(), ...merged])];
    delete value[scalar];
    notes.push(`merge_scalar_into_plural:/${scalar}`);
  }
  return notes;
}

function dropUnknownFilterValues(
  toolName: string,
  value: Record<string, unknown>,
  schema: Record<string, unknown> | undefined
): string[] {
  const properties = isRecord(schema?.properties) ? schema.properties : {};
  const notes: string[] = [];
  for (const key of TOOL_OPEN_FILTER_KEYS[toolName] ?? []) {
    const slot = properties[key];
    const allowed = isRecord(slot) && Array.isArray(slot.enum) ? slot.enum : undefined;
    if (!allowed || value[key] === undefined || allowed.includes(value[key])) continue;
    delete value[key];
    notes.push(`drop_unknown_filter_value:/${key}`);
  }
  return notes;
}
