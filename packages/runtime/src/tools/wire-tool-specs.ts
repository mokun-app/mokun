/**
 * Wire-identical tool surface for KV prefix cache.
 *
 * The freeze path in `assemble-request-tool-surface` and the session warmup
 * (6-18) must emit the **same** tool bytes the live turn will send. Warmup that
 * skips compact/intent injection prefills a foreign schema and buys almost
 * nothing (measured Lauf Q: warmup tools ≠ main tools on every name).
 *
 * Also: tool-schema strings are part of the absolute prompt prefix. A single
 * non-ASCII character that flips encoding (`≥` → `��`) is a full cold prefill
 * (Lauf Q req 33: `cache_n = 0`, `prompt_n ≈ 20.8k`). Canonicalize at freeze.
 */

import { createHash } from "node:crypto";

import type { ProviderToolDefinition } from "../provider/openai-compatible-gateway.js";
import { applyChatSurfaceToolOverlays } from "../chat/chat-surface-tool-overlays.js";
import { compactToolDefinitions } from "./compact-tool-schemas.js";
import { injectIntentField } from "../agent/airlock/intent-field.js";

/** Common punctuation that has bitten the wire as encoding flaps. */
const SCHEMA_TEXT_ASCII: ReadonlyArray<readonly [RegExp, string]> = [
  [/≥/g, ">="],
  [/≤/g, "<="],
  [/≠/g, "!="],
  [/×/g, "x"],
  [/→/g, "->"],
  [/←/g, "<-"],
  [/—|–/g, "-"],
  [/…/g, "..."],
  [/\uFFFD+/g, ""]
];

/** NFC + ASCII substitutes for tool-schema prose (descriptions only). */
export function canonicalizeSchemaText(text: string): string {
  let out = text.normalize("NFC");
  for (const [pattern, replacement] of SCHEMA_TEXT_ASCII) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function canonicalizeJsonValue(value: unknown): unknown {
  if (typeof value === "string") return canonicalizeSchemaText(value);
  if (Array.isArray(value)) return value.map(canonicalizeJsonValue);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      out[key] = canonicalizeJsonValue(child);
    }
    return out;
  }
  return value;
}

/**
 * Deep-clone + canonicalize so frozen specs never share mutable nested objects
 * with the tool registry (shared refs were the other half of the schema-flap
 * class: any in-place edit would rewrite the prefix mid-session).
 */
export function freezeToolSpecBytes(specs: ProviderToolDefinition[]): ProviderToolDefinition[] {
  const cloned = JSON.parse(JSON.stringify(specs)) as ProviderToolDefinition[];
  return canonicalizeJsonValue(cloned) as ProviderToolDefinition[];
}

export interface FrozenWireToolSpecsOptions {
  /** Mirror `modelProfile.intentTracing === "on"`. */
  intentTracing: boolean;
  /**
   * Chat surface: append the chat description overlays AFTER compaction —
   * compaction replaces descriptions with routing cards, so an overlay applied
   * earlier never reached the wire.
   */
  chatSurface?: boolean;
}

/**
 * The exact tool block the first (and subsequent frozen) live turns send —
 * compact always-on schemas, optional intent field, then byte-stable freeze.
 */
export function buildFrozenWireToolSpecs(
  specs: readonly ProviderToolDefinition[],
  options: FrozenWireToolSpecsOptions
): ProviderToolDefinition[] {
  if (specs.length === 0) return [];
  // De-duplicate by name, first occurrence wins — the same rule `ToolRegistry`
  // applies. Without it the guarantee this module exists for is only as good as
  // its sloppiest caller: the session warmup builds from a raw descriptor list
  // while the live turn builds from the registry, so one duplicated entry made
  // the two blocks differ and the warmup prefilled a schema no turn would send.
  // Measured 2026-07-30: warmup 49 tools / 48.174 B vs live 47 / 43.464 B,
  // every task, because two tools appeared twice upstream.
  const deduped: ProviderToolDefinition[] = [];
  const seen = new Set<string>();
  for (const spec of specs) {
    const name = spec.function.name;
    if (seen.has(name)) continue;
    seen.add(name);
    deduped.push(spec);
  }
  const compacted = options.chatSurface
    ? applyChatSurfaceToolOverlays(compactToolDefinitions(deduped))
    : compactToolDefinitions(deduped);
  // The intent contract is rendered once in the stable TOOL USE prompt. Keep
  // the transport-only `i` field on every schema, but never repeat its prose
  // description across the complete frozen surface.
  const withIntent = options.intentTracing ? injectIntentField(compacted, false) : compacted;
  return freezeToolSpecBytes(withIntent);
}

/**
 * Deterministic membership/order/bytes fingerprint of a frozen (or raw) tool
 * block. Size fields are recorded, never used as a shrink target — fail only
 * on unexpected membership, order, or hash mutation.
 */
export interface WireToolSurfaceFingerprint {
  names: string[];
  count: number;
  bytes: number;
  /** Rough UTF-8 bytes/4 estimate — instrumentation only, not a shrink target. */
  estimatedTokens: number;
  hash: string;
}

const serializedSpecs = new WeakMap<
  readonly ProviderToolDefinition[],
  { count: number; json: string }
>();

/**
 * `JSON.stringify` of a tool block, computed once per array. A wire tool block
 * is deep-cloned at freeze (`freezeToolSpecBytes`) and never edited in place,
 * so identity plus length identifies its bytes; a turn reads the ~45 KB block
 * from several owners (token estimate, fingerprint, drift observer, prefix ruler).
 */
export function serializeToolSpecs(specs: readonly ProviderToolDefinition[]): string {
  const known = serializedSpecs.get(specs);
  if (known && known.count === specs.length) return known.json;
  const json = JSON.stringify(specs);
  serializedSpecs.set(specs, { count: specs.length, json });
  return json;
}

export function fingerprintWireToolSpecs(
  specs: readonly ProviderToolDefinition[] | undefined
): WireToolSurfaceFingerprint {
  const list = specs ?? [];
  const names = list.map((spec) => spec.function.name);
  const serialized = serializeToolSpecs(list);
  const bytes = Buffer.byteLength(serialized, "utf8");
  return {
    names,
    count: names.length,
    bytes,
    estimatedTokens: Math.ceil(bytes / 4),
    hash: createHash("sha256").update(serialized).digest("hex")
  };
}
