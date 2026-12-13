/**
 * A value built on the first call and kept: a module whose package loads
 * through it (`loadOnce(() => require("pkg"))`, with `require` from
 * `createRequire(import.meta.url)`) costs a process nothing until it is used.
 * The specifier stays a literal at the call site, where the dynamic-load
 * inventory checks it.
 */
export function loadOnce<T>(load: () => T): () => T {
  let loaded: { value: T } | undefined;
  return () => {
    loaded ??= { value: load() };
    return loaded.value;
  };
}
