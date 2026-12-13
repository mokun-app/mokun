import AjvImport, { type ErrorObject, type ValidateFunction } from "ajv";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { truncate } from "../../utils/text-utils.js";

// The package is CommonJS: under NodeNext its default import is typed as the module, not the class.
const Ajv = AjvImport as unknown as new (options: Record<string, unknown>) => {
  compile(schema: object): ValidateFunction;
};
const ajv = new Ajv({ strict: false, allErrors: true, coerceTypes: false, useDefaults: false });
const cache = new WeakMap<object, ValidateFunction>();

export interface SchemaValidationResult {
  valid: boolean;
  unsupported: boolean;
  errors: Array<{ path: string; message: string }>;
}

export function validateToolArguments(
  schema: Record<string, unknown> | undefined,
  value: unknown
): SchemaValidationResult {
  if (!schema) return { valid: true, unsupported: false, errors: [] };
  try {
    let validator = cache.get(schema);
    if (!validator) {
      validator = ajv.compile(schema);
      cache.set(schema, validator);
    }
    const valid = validator(value);
    return {
      valid: Boolean(valid),
      unsupported: false,
      errors: valid ? [] : formatErrors(validator.errors ?? [], value)
    };
  } catch (error) {
    return {
      valid: true,
      unsupported: true,
      errors: [
        {
          path: "",
          message: `schema unsupported: ${unknownErrorMessage(error)}`
        }
      ]
    };
  }
}

const UNION_KEYWORDS = new Set(["anyOf", "oneOf"]);
/** @provenance cap */
const MAX_ERROR_LINES = 5;

/** At most five error lines for the model; the rest is counted, not listed. */
/**
 * Top-level keys of `args` that `schema` does not declare. Validation lets
 * them through (root schemas stay open), so the model would otherwise never
 * learn that a key it relied on is not part of the tool. A schema without a
 * `properties` record, or one that opens extra keys on purpose, declares none.
 */
export function undeclaredArgumentKeys(
  schema: Record<string, unknown> | undefined,
  args: Record<string, unknown>
): string[] {
  const properties = schema?.properties;
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) return [];
  const extra = schema.additionalProperties;
  if (extra !== undefined && extra !== false) return [];
  return Object.keys(args).filter((key) => !Object.hasOwn(properties, key));
}

export function capErrorLines<T extends { path: string; message: string }>(
  errors: readonly T[]
): Array<{ path: string; message: string }> {
  if (errors.length <= MAX_ERROR_LINES) return [...errors];
  return [
    ...errors.slice(0, MAX_ERROR_LINES),
    { path: "…", message: `+${errors.length - MAX_ERROR_LINES} more` }
  ];
}

/**
 * Ajv lists every branch of a union and then a line that says nothing ("must
 * match a schema in anyOf"). One line per union names what would have been
 * accepted instead: the types of the branches, the values of a discriminator,
 * or, when the branches differ deeper, the errors of the closest branch.
 */
function formatErrors(errors: readonly ErrorObject[], root: unknown) {
  const out: Array<{ path: string; message: string }> = [];
  const consumed = new Set<ErrorObject>();
  for (const union of errors) {
    if (!UNION_KEYWORDS.has(union.keyword)) continue;
    const branches = errors.filter(
      (error) => error !== union && error.schemaPath.startsWith(`${union.schemaPath}/`)
    );
    for (const branch of branches) consumed.add(branch);
    consumed.add(union);
    out.push(...collapseUnion(union, branches, root));
  }
  const rest = errors.filter((error) => !consumed.has(error)).map((e) => formatError(e, root));
  return dedupe([...rest, ...out]);
}

function dedupe(errors: Array<{ path: string; message: string }>) {
  const seen = new Set<string>();
  return errors.filter((error) => {
    const key = `${error.path}\u0000${error.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function collapseUnion(union: ErrorObject, branches: readonly ErrorObject[], root: unknown) {
  const here = union.instancePath;
  const actual = valueAtPointer(root, here);
  const types = branches.filter((error) => error.keyword === "type" && error.instancePath === here);
  if (types.length > 0 && types.length === branches.length) {
    const names = [
      ...new Set(types.flatMap((error) => [(error.params as { type?: unknown }).type].flat()))
    ];
    return [
      { path: here || "/", message: `must be ${names.join(" or ")} (got ${kindOf(actual)})` }
    ];
  }
  const consts = branches.filter((error) => error.keyword === "const" || error.keyword === "enum");
  const discriminators = new Set(consts.map((error) => error.instancePath));
  if (consts.length > 0 && discriminators.size === 1) {
    const at = consts[0]!.instancePath;
    const allowed = [
      ...new Set(
        consts.flatMap((error) => {
          const params = error.params as { allowedValue?: unknown; allowedValues?: unknown[] };
          return (params.allowedValues ?? [params.allowedValue]).map((v) => JSON.stringify(v));
        })
      )
    ].join(" or ");
    return [
      {
        path: at || "/",
        message: `must be ${allowed} (got ${describeValue(valueAtPointer(root, at))})`
      }
    ];
  }
  const byBranch = new Map<string, ErrorObject[]>();
  for (const error of branches) {
    const key = error.schemaPath.slice(union.schemaPath.length + 1).split("/")[0] ?? "";
    byBranch.set(key, [...(byBranch.get(key) ?? []), error]);
  }
  const closest = [...byBranch.values()].sort((a, b) => a.length - b.length)[0] ?? [];
  if (closest.length === 0) {
    return [
      { path: here || "/", message: `matches none of the allowed shapes (got ${kindOf(actual)})` }
    ];
  }
  return closest.map((error) => formatError(error, root));
}

/**
 * Ajv's enum / extra-key / type messages leave out what the model needs to fix
 * the call ("must be equal to one of the allowed values"); name the allowed
 * values, the value that arrived, the unknown key and the kind of value that
 * sat at a wrong type, so a retry can be correct.
 */
function formatError(error: ErrorObject, root: unknown): { path: string; message: string } {
  const path = error.instancePath || "/";
  const params = error.params as Record<string, unknown>;
  if (error.keyword === "enum" && Array.isArray(params.allowedValues)) {
    const allowed = params.allowedValues.map((value) => JSON.stringify(value)).join(", ");
    return {
      path,
      message: `must be one of ${allowed} (got ${describeValue(valueAtPointer(root, error.instancePath))})`
    };
  }
  if (error.keyword === "const" && "allowedValue" in params) {
    return {
      path,
      message: `must be ${JSON.stringify(params.allowedValue)} (got ${describeValue(valueAtPointer(root, error.instancePath))})`
    };
  }
  if (error.keyword === "type") {
    const expected = [params.type].flat().join(" or ");
    return {
      path,
      message: `must be ${expected} (got ${kindOf(valueAtPointer(root, error.instancePath))})`
    };
  }
  if (error.keyword === "additionalProperties" && typeof params.additionalProperty === "string") {
    return { path, message: `has unknown property ${JSON.stringify(params.additionalProperty)}` };
  }
  const got = valueAtPointer(root, error.instancePath);
  const size = Array.isArray(got) ? got.length : typeof got === "string" ? [...got].length : -1;
  if (size >= 0 && typeof params.limit === "number") {
    const unit = Array.isArray(got) ? "items" : "characters";
    if (error.keyword === "minItems" || error.keyword === "minLength") {
      return { path, message: `must have at least ${params.limit} ${unit} (got ${size})` };
    }
    if (error.keyword === "maxItems" || error.keyword === "maxLength") {
      return { path, message: `must have at most ${params.limit} ${unit} (got ${size})` };
    }
  }
  if (error.keyword === "pattern" && typeof params.pattern === "string") {
    return { path, message: `must match pattern ${params.pattern} (got ${describeValue(got)})` };
  }
  return { path, message: error.message ?? error.keyword };
}

function valueAtPointer(root: unknown, pointer: string): unknown {
  let current = root;
  for (const raw of pointer.split("/").slice(1)) {
    const key = raw.replace(/~1/g, "/").replace(/~0/g, "~");
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function kindOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  if (value === undefined) return "nothing";
  return `${typeof value === "object" ? "an" : "a"} ${typeof value}`;
}

function describeValue(value: unknown): string {
  const text = value === undefined ? "nothing" : JSON.stringify(value);
  return truncate(text, 57, "...");
}
