/**
 * What Mokun has learned about one serving identity's tool grammar, kept across
 * restarts: the sibling of `wire-support-evidence.ts`.
 */

import path from "node:path";

import {
  servingCapabilityIdentityKey,
  type ServingCapabilityIdentity
} from "../models/request-context-identity.js";
import { readVersionedStoreOutcomeSync, writeVersionedStoreSync } from "../utils/storage-kit.js";
import { isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * How far one serving identity has left the strict tool grammar, because that
 * grammar writes declared keys in declared order and a model that writes them
 * in another order loses arguments. Absent: strict tools.
 *
 * - `unforced`: the native channel without `strict` — a server that builds its
 *   grammar from that flag (Splash) then lets the model write any order, and
 *   still parses the model's own call syntax.
 * - `free`: unforced, and a call since wrote declared keys out of order. No
 *   grammar orders them, so a key missing later is the model's own.
 * - `text`: still ordered without `strict` — the in-band text transport.
 */
export type ToolGrammarRung = "unforced" | "free" | "text";

const TOOL_GRAMMAR_RUNGS: readonly string[] = ["unforced", "free", "text"];

const toolGrammarRungs = new Map<string, ToolGrammarRung>();

const ORDER_GRAMMAR_STORE_FILE = "wire-support-evidence.json";
/** @provenance contract */
const ORDER_GRAMMAR_SCHEMA_VERSION = 2;

function isRungTable(value: unknown): value is Record<string, ToolGrammarRung> {
  return (
    isRecord(value) &&
    Object.values(value).every((rung) => TOOL_GRAMMAR_RUNGS.includes(rung as string))
  );
}

/** Version 1 listed the identities seen ordering under `strict`: their next rung is to drop it. */
function migrateOrderedList(
  payload: Record<string, unknown>,
  fromVersion: number
): Record<string, ToolGrammarRung> | null {
  const keys = payload.data;
  if (fromVersion !== 1 || !Array.isArray(keys)) return null;
  return Object.fromEntries(
    keys.filter((key): key is string => typeof key === "string").map((key) => [key, "unforced"])
  );
}

const ORDER_GRAMMAR_STORE_OPTIONS = { validate: isRungTable, migrate: migrateOrderedList };

let orderGrammarStorePath: string | undefined;
let orderGrammarStoreLoaded = false;

/**
 * Order enforcement belongs to the serving stack, not to one model's weights:
 * the verdict is also filed under the stack (provider + endpoint, no model, no
 * fingerprints), so a model or instance never seen there starts from it.
 */
function toolGrammarStackKey(identity: ServingCapabilityIdentity = {}): string | undefined {
  if (!identity.endpointUrl) return undefined;
  return servingCapabilityIdentityKey("", {
    provider: identity.provider ?? "openai-compatible",
    endpointUrl: identity.endpointUrl
  });
}

const RUNG_ORDER: readonly ToolGrammarRung[] = ["unforced", "free", "text"];

/** Stores written before the stack verdict existed: the highest rung seen per endpoint stands for it. */
function backfillStackRungs(): void {
  for (const [key, rung] of [...toolGrammarRungs]) {
    const parsed: unknown = JSON.parse(key);
    if (!isRecord(parsed) || parsed.modelId === "") continue;
    const stackKey = JSON.stringify({
      provider: parsed.provider,
      endpoint: parsed.endpoint,
      modelId: "",
      templateFingerprint: null,
      instanceFingerprint: null
    });
    const known = toolGrammarRungs.get(stackKey);
    if (!known || RUNG_ORDER.indexOf(rung) > RUNG_ORDER.indexOf(known)) {
      toolGrammarRungs.set(stackKey, rung);
    }
  }
}

/** The gateway reports an unconfigured provider as `openai-compatible`; its payload builder names none. */
function toolGrammarKey(modelId: string, identity: ServingCapabilityIdentity = {}): string {
  return servingCapabilityIdentityKey(modelId, {
    ...identity,
    provider: identity.provider ?? "openai-compatible"
  });
}

/**
 * Keep the grammar observations across restarts. Each costs a failed call to
 * learn (and on the text rung a full re-prefill), so they outlive the process.
 * Without a directory they stay process-local.
 */
export function configureWireSupportEvidenceStore(directory: string | undefined): void {
  const next = directory ? path.join(directory, ORDER_GRAMMAR_STORE_FILE) : undefined;
  if (next === orderGrammarStorePath) return;
  orderGrammarStorePath = next;
  orderGrammarStoreLoaded = false;
}

function ensureOrderGrammarLoaded(): void {
  if (orderGrammarStoreLoaded || !orderGrammarStorePath) return;
  orderGrammarStoreLoaded = true;
  const outcome = readVersionedStoreOutcomeSync<Record<string, ToolGrammarRung>>(
    orderGrammarStorePath,
    { schemaVersion: ORDER_GRAMMAR_SCHEMA_VERSION, ...ORDER_GRAMMAR_STORE_OPTIONS }
  );
  if (outcome.state === "io") orderGrammarStoreLoaded = false;
  if (outcome.state !== "ok") return;
  for (const [key, rung] of Object.entries(outcome.data)) toolGrammarRungs.set(key, rung);
  backfillStackRungs();
}

function persistOrderGrammar(): void {
  if (!orderGrammarStorePath) return;
  try {
    writeVersionedStoreSync(
      orderGrammarStorePath,
      ORDER_GRAMMAR_SCHEMA_VERSION,
      Object.fromEntries(toolGrammarRungs),
      ORDER_GRAMMAR_STORE_OPTIONS
    );
  } catch (error) {
    // An optimization: the next process relearns it.
    noteSuppressedError("tool-grammar-evidence.persistOrderGrammar", error, "best-effort");
  }
}

function latchToolGrammarRung(
  modelId: string,
  identity: ServingCapabilityIdentity | undefined,
  rung: ToolGrammarRung
): void {
  toolGrammarRungs.set(toolGrammarKey(modelId, identity), rung);
  const stackKey = toolGrammarStackKey(identity);
  if (stackKey) toolGrammarRungs.set(stackKey, rung);
  persistOrderGrammar();
}

/**
 * Where this serving identity stands: its own observation, else the stack's
 * verdict. The text rung is inherited only as `unforced` — in-band transport
 * is entered on the identity's own evidence, never by a stranger's.
 */
export function toolGrammarRung(
  modelId: string,
  identity?: ServingCapabilityIdentity
): ToolGrammarRung | undefined {
  ensureOrderGrammarLoaded();
  const own = toolGrammarRungs.get(toolGrammarKey(modelId, identity));
  if (own) return own;
  const stackKey = toolGrammarStackKey(identity);
  const stack = stackKey ? toolGrammarRungs.get(stackKey) : undefined;
  return stack === "text" ? "unforced" : stack;
}

/**
 * One response lost arguments to declared order: a mangled key (`"code] "`,
 * `"path a.pdf"`) or a target key the grammar foreclosed. Climbs one rung and
 * returns where the identity stands. `strictSent`: whether Mokun marks this
 * endpoint's tools `strict` — where it does not, dropping the mark changes
 * nothing, so the first evidence already takes the text rung.
 */
export function recordArgumentOrderEvidence(
  modelId: string,
  identity: ServingCapabilityIdentity | undefined,
  strictSent: boolean
): ToolGrammarRung {
  const current = toolGrammarRung(modelId, identity);
  if (current === "free" || current === "text") return current;
  const next: ToolGrammarRung = current === undefined && strictSent ? "unforced" : "text";
  latchToolGrammarRung(modelId, identity, next);
  console.warn(
    `[wire-support] ${modelId}: the endpoint's tool grammar enforces declared argument order — ${
      next === "text" ? "tool calls move to the text transport" : "tools go without strict"
    }`
  );
  return next;
}

/** A call on the `unforced` rung wrote declared keys out of order. */
export function recordFreeArgumentOrder(
  modelId: string,
  identity?: ServingCapabilityIdentity
): void {
  if (toolGrammarRung(modelId, identity) !== "unforced") return;
  latchToolGrammarRung(modelId, identity, "free");
}

/** Forgets every learned rung and the store (`resetWireSupportEvidence`). */
export function resetToolGrammarEvidence(): void {
  toolGrammarRungs.clear();
  orderGrammarStorePath = undefined;
  orderGrammarStoreLoaded = false;
}
