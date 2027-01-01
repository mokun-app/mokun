import { noteSuppressedError } from "../utils/unknown-error.js";

/** What an OpenAI-style error body says about itself, read without trusting its shape. */
export interface ProviderErrorFields {
  message?: string;
  type?: string;
  code?: string;
}

export function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** The HTTP error status an error envelope names as its `status` or its numeric `code`. */
export function declaredHttpStatus(envelope: Record<string, unknown> | undefined) {
  return [envelope?.status, envelope?.code]
    .filter((value) => typeof value === "number" || typeof value === "string")
    .map(Number)
    .find((value) => Number.isInteger(value) && value >= 400 && value < 600);
}

export function looksLikeJsonBlob(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.startsWith("{") || trimmed.startsWith("[") || /"error"\s*:/.test(trimmed);
}

function parseJsonObject(raw: string): Record<string, unknown> | undefined {
  const start = raw.indexOf("{");
  if (start < 0) return undefined;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i]!;
    if (inString) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth !== 0) continue;
      try {
        const parsed: unknown = JSON.parse(raw.slice(start, i + 1));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
        return parsed as Record<string, unknown>;
      } catch (error) {
        noteSuppressedError("provider-error-fields.parseJsonObject", error, "probe");
        return undefined;
      }
    }
  }
  return undefined;
}

function providerErrorFields(message?: string, type?: string, code?: string): ProviderErrorFields {
  const out: ProviderErrorFields = {};
  if (message) out.message = message;
  if (type) out.type = type;
  if (code) out.code = code;
  return out;
}

/** Pull the provider's human `message` / `code` out of OpenAI-style JSON bodies. */
export function extractProviderErrorFields(raw: string): ProviderErrorFields {
  const obj = parseJsonObject(raw);
  if (!obj) return {};
  const nested = obj.error;
  if (typeof nested === "string") {
    return providerErrorFields(nested, stringField(obj.type), stringField(obj.code));
  }
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    const err = nested as Record<string, unknown>;
    return providerErrorFields(
      stringField(err.message) ?? stringField(err.msg),
      stringField(err.type) ?? stringField(obj.type),
      stringField(err.code) ?? stringField(obj.code)
    );
  }
  return providerErrorFields(
    stringField(obj.message) ?? stringField(obj.detail) ?? stringField(obj.error_message),
    stringField(obj.type),
    stringField(obj.code)
  );
}
