/**
 * Canonical JSON: object keys sorted recursively, arrays in order, undefined
 * members dropped. The stable input for content hashes a user consents to
 * (skill hooks blocks, project hooks configs) — key order is not content.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * Identity of a value as a JSON file stores it: the JSON round trip first
 * (`undefined` array slots become null, Dates strings), then `canonicalJson`.
 * Compares a spec in memory with the one saved before it.
 */
export function storedJsonIdentity(value: unknown): string {
  return canonicalJson(JSON.parse(JSON.stringify(value ?? null)) as unknown);
}
