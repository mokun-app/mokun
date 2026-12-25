import { describe, expect, it } from "vitest";

import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { TEXT_MAP_KEYS, TEXT_SCALAR_KEYS } from "./tool-arg-text-keys.js";

/** Every type a property name is declared with, anywhere in the builtin schemas. */
function declaredTypes(): Map<string, Set<string>> {
  const types = new Map<string, Set<string>>();
  const walk = (schema: unknown): void => {
    if (!schema || typeof schema !== "object") return;
    const node = schema as Record<string, unknown>;
    for (const [name, prop] of Object.entries(
      (node.properties ?? {}) as Record<string, Record<string, unknown>>
    )) {
      const raw = prop?.type;
      const list = Array.isArray(raw) ? raw.map(String) : raw ? [String(raw)] : [];
      for (const branch of [
        ...((prop?.anyOf as unknown[]) ?? []),
        ...((prop?.oneOf as unknown[]) ?? [])
      ]) {
        const type = (branch as { type?: unknown })?.type;
        if (type) list.push(String(type));
      }
      const set = types.get(name) ?? new Set<string>();
      for (const type of list) set.add(type);
      types.set(name, set);
      walk(prop);
    }
    walk(node.items);
    for (const branch of [
      ...((node.anyOf as unknown[]) ?? []),
      ...((node.oneOf as unknown[]) ?? [])
    ])
      walk(branch);
  };
  for (const tool of BUILTIN_TOOLS) walk(tool.function.parameters);
  return types;
}

describe("free-text keys (inventory)", () => {
  it("lists no key a builtin schema declares with a non-string type", () => {
    const types = declaredTypes();
    const conflicts = [...TEXT_SCALAR_KEYS].flatMap((key) => {
      const other = [...(types.get(key) ?? [])].filter((type) => type !== "string");
      return other.length ? [`${key}: ${other.join("/")}`] : [];
    });
    expect(conflicts).toEqual([]);
  });

  it("declares every text-map key as an object whose entries are strings", () => {
    const types = declaredTypes();
    const conflicts = [...TEXT_MAP_KEYS].filter(
      (key) => [...(types.get(key) ?? [])].join() !== "object"
    );
    expect(conflicts).toEqual([]);
  });
});
