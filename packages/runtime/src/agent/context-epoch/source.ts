import {
  UNAVAILABLE,
  type ContextPlacement,
  type ContextSource,
  type ContextSourceKey,
  type LoadResult
} from "./types.js";

/**
 * Build a ContextSource with defaults: identity serialize/deserialize and
 * JSON-stringify equality. Callers still supply load + renderers.
 */
export function defineContextSource<T>(spec: {
  key: ContextSourceKey;
  required?: boolean;
  placement?: ContextPlacement;
  serialize?: (value: T) => unknown;
  deserialize?: (json: unknown) => T;
  load: () => LoadResult<T> | Promise<LoadResult<T>>;
  renderBaseline: (value: T) => string;
  renderUpdate: (previous: T, current: T) => string;
  equal?: (a: T, b: T) => boolean;
}): ContextSource<T> {
  const source: ContextSource<T> = {
    key: spec.key,
    serialize: spec.serialize ?? ((value: T) => value),
    deserialize: spec.deserialize ?? ((json: unknown) => json as T),
    load: spec.load,
    renderBaseline: spec.renderBaseline,
    renderUpdate: spec.renderUpdate
  };
  if (spec.required !== undefined) {
    Object.assign(source, { required: spec.required });
  }
  if (spec.placement !== undefined) {
    Object.assign(source, { placement: spec.placement });
  }
  if (spec.equal) {
    Object.assign(source, { equal: spec.equal });
  }
  return source;
}

export function valuesEqual<T>(source: ContextSource<T>, a: T, b: T): boolean {
  if (source.equal) return source.equal(a, b);
  return JSON.stringify(source.serialize(a)) === JSON.stringify(source.serialize(b));
}

export { UNAVAILABLE };
