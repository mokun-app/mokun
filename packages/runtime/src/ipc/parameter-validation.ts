import { isRecord } from "../utils/unknown-record.js";
import { IPC_PARAM_SHAPES } from "./param-shapes/index.js";
import type { ParamKind, ParamShape } from "./param-shapes/types.js";
import { IPC_PARAM_REFINEMENTS } from "./parameter-refinements.js";

function kindAccepts(kind: ParamKind, value: unknown): boolean {
  if (typeof kind !== "string") return typeof value === "string" && kind.includes(value);
  switch (kind) {
    case "string":
      return typeof value === "string";
    case "id":
      return typeof value === "string" && value.trim().length > 0;
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "int":
      return Number.isInteger(value);
    case "boolean":
      return typeof value === "boolean";
    case "object":
      return isRecord(value);
    case "array":
      return Array.isArray(value);
    case "any":
      return true;
  }
}

function kindLabel(kind: ParamKind): string {
  if (typeof kind !== "string") return kind.join(" or ");
  return kind === "id" ? "a non-empty string" : `a ${kind}`;
}

function shapeFor(method: string): ParamShape | undefined {
  return Object.prototype.hasOwnProperty.call(IPC_PARAM_SHAPES, method)
    ? IPC_PARAM_SHAPES[method as keyof typeof IPC_PARAM_SHAPES]
    : undefined;
}

function requiredKeys(shape: NonNullable<ParamShape>): string[] {
  return Object.keys(shape).filter((key) => !key.endsWith("?"));
}

/**
 * Check `params` against the method's declared shape (`param-shapes/`), then
 * its cross-key refinement. A violation throws; the router answers it as 400.
 * A method without a declaration passes (the router answers it 404).
 */
export function assertIpcMethodParams(method: string, params: unknown): void {
  const shape = shapeFor(method);
  if (!shape) return;
  const absent = params === undefined || params === null;
  if (absent ? requiredKeys(shape).length > 0 : !isRecord(params)) {
    throw new Error(`${method} params must be an object`);
  }
  const input = absent ? {} : (params as Record<string, unknown>);
  for (const [declared, kind] of Object.entries(shape)) {
    const optional = declared.endsWith("?");
    const key = optional ? declared.slice(0, -1) : declared;
    const value = input[key];
    if (value === undefined || (optional && value === null)) {
      if (!optional) throw new Error(`${method} requires ${key} (${kindLabel(kind)})`);
      continue;
    }
    if (!kindAccepts(kind, value)) throw new Error(`${method} ${key} must be ${kindLabel(kind)}`);
  }
  IPC_PARAM_REFINEMENTS[method]?.(method, input);
}

/**
 * Params as the processors see them: a method whose keys are all optional gets
 * `{}` for absent params, so a processor may destructure without guarding.
 */
export function normalizeIpcParams(method: string, params: unknown): unknown {
  const shape = shapeFor(method);
  if ((params === undefined || params === null) && shape && requiredKeys(shape).length === 0) {
    return Object.keys(shape).length > 0 ? {} : params;
  }
  return params;
}
