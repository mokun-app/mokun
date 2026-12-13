import { sanitizeServerDeclaredText } from "../agent/provenance/hidden-text-sanitizer.js";

/** Schema keywords whose string values the model reads as prose, or picks from. */
const SCHEMA_TEXT_KEYS = new Set(["description", "title", "$comment", "const", "default"]);

/**
 * A server's input schema as the model may see it: every prose field and enum
 * member is third-party text, so it loses invisible characters and harness
 * markers. Property names and structure are left alone (they are the call's
 * arguments).
 */
export function sanitizeSchemaText(node: unknown, key?: string): unknown {
  if (typeof node === "string") {
    return key !== undefined && SCHEMA_TEXT_KEYS.has(key) ? sanitizeServerDeclaredText(node) : node;
  }
  if (Array.isArray(node)) {
    return node.map((entry) =>
      typeof entry === "string" && (key === "enum" || key === "examples")
        ? sanitizeServerDeclaredText(entry)
        : sanitizeSchemaText(entry, key)
    );
  }
  if (node && typeof node === "object") {
    return Object.fromEntries(
      Object.entries(node as Record<string, unknown>).map(([name, value]) => [
        name,
        // `properties` keys are argument names, not keywords.
        key === "properties" ? sanitizeSchemaText(value) : sanitizeSchemaText(value, name)
      ])
    );
  }
  return node;
}
