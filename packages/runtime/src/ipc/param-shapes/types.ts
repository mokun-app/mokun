/**
 * What a parameter value must be. `id` is a non-empty string, `int` an integer,
 * a string array an enum, `any` only has to be present when required.
 */
export type ParamKind =
  | "string"
  | "id"
  | "number"
  | "int"
  | "boolean"
  | "object"
  | "array"
  | "any"
  | readonly string[];

/**
 * The keys a method reads from its params object. A trailing `?` marks a key
 * optional (absent or null passes); every other key must be present. Keys not
 * listed are accepted untouched: a client may send more than the contract
 * names, and the companion tier is narrowed by `method-risk-map.ts`, not here.
 * `null` is a method that reads no params.
 */
export type ParamShape = Readonly<Record<string, ParamKind>> | null;

/** One shape per method of a protocol interface; a missing method fails `tsc`. */
export type ParamShapes<Methods> = Record<keyof Methods, ParamShape>;
