/**
 * `MyClass.handleClick`, `Mod::run` and `pkg.Type.method` name a member by its
 * owner; the index stores identifiers, so every lookup reduces such a name to
 * its leaf. The index keeps no owner per symbol, so the owner cannot narrow
 * the hits here (SCIP symbols do carry it, see `scip-index.ts`).
 */
export function splitQualifiedSymbol(symbol: string): { leaf: string; owner?: string } {
  const parts = symbol
    .split(/::|\./)
    .map((part) => part.trim())
    .filter(Boolean);
  const leaf = parts.pop();
  if (leaf === undefined) return { leaf: symbol.trim() };
  const owner = parts.pop();
  return owner === undefined ? { leaf } : { leaf, owner };
}
