import { isRecord } from "../domain/is-record.js";

/** One scope an answer may be remembered for (`PermissionAlwaysOption` of the runtime's dialog text). */
export interface PermissionAlwaysOptionView {
  id: string;
  kind: "path" | "rule" | "prefix" | "mcpTool" | "mode";
  label: string;
  help: string;
  /** The folder, the settings rule, the approval mode (`mode`), or the first name of `values`. */
  value: string;
  /** Every command prefix or tool name the choice saves. */
  values: string[];
  /** How far a remembered command reaches; sent back with the choice. */
  scope?: "project" | "global";
  /** Heading of the choices that differ only in `scope`, and this one's text under it. */
  group?: string;
  shortLabel?: string;
}

const ALWAYS_KINDS: ReadonlySet<string> = new Set(["path", "rule", "prefix", "mcpTool", "mode"]);

export function readAlwaysOption(value: unknown): PermissionAlwaysOptionView | null {
  if (!isRecord(value)) return null;
  const { id, kind, label, help, value: target, values, scope, group, shortLabel } = value;
  if (typeof id !== "string" || typeof kind !== "string" || !ALWAYS_KINDS.has(kind)) return null;
  if (typeof label !== "string" || typeof target !== "string") return null;
  const list = Array.isArray(values)
    ? values.filter((entry): entry is string => typeof entry === "string")
    : [];
  return {
    id,
    kind: kind as PermissionAlwaysOptionView["kind"],
    label,
    help: typeof help === "string" ? help : "",
    value: target,
    values: list.length > 0 ? list : [target],
    ...(scope === "project" || scope === "global" ? { scope } : {}),
    ...(typeof group === "string" ? { group } : {}),
    ...(typeof shortLabel === "string" ? { shortLabel } : {})
  };
}
