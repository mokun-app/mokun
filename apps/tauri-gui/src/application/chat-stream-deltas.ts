/**
 * Wire shape of the chat transcript's deltas. The merge is the runtime's
 * (`applyMessagesDelta` / `applyLiveTurnDelta`); this module validates what
 * arrives and keeps the full-frame window merge. The stream-ordering policy
 * lives in `chat-stream-reducer.ts`.
 */
import type {
  LiveTurnDelta,
  LiveTurnPresentation,
  MessagesDelta,
  TurnStepSnapshot
} from "@mokun/runtime/ipc/browser";
import { isRecord } from "../domain/is-record.js";

export interface WireMessage {
  id: string;
  order: number;
  [key: string]: unknown;
}

/** Fields a live-turn delta carries when they change: a value sets, `null` clears. */
const DELTA_FIELDS: Record<
  Exclude<keyof LiveTurnPresentation, "turnId" | "steps" | "startedAt">,
  (value: unknown) => boolean
> = {
  collapseSummary: (value) => typeof value === "string",
  collapsePhrases: Array.isArray,
  groups: Array.isArray,
  filesChanged: isRecord,
  deliverableFiles: Array.isArray,
  designStage: isRecord,
  bodiesDeferred: (value) => typeof value === "boolean"
};

export function hasWireId(value: unknown): value is { id: string } {
  return isRecord(value) && typeof value.id === "string" && value.id.length > 0;
}

function readWireSteps(value: unknown): TurnStepSnapshot[] | null {
  return Array.isArray(value) && value.every(hasWireId) ? (value as TurnStepSnapshot[]) : null;
}

export function readWireLiveTurn(value: unknown): LiveTurnPresentation | null | "malformed" {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) return "malformed";
  if (typeof value.turnId !== "string" || value.turnId.length === 0) return "malformed";
  const steps = readWireSteps(value.steps);
  if (!steps) return "malformed";
  return {
    ...value,
    turnId: value.turnId,
    steps,
    startedAt: typeof value.startedAt === "number" ? value.startedAt : 0
  } as LiveTurnPresentation;
}

export function readWireMessagesDelta(value: unknown): MessagesDelta | null {
  if (!isRecord(value) || !Array.isArray(value.upsert) || !value.upsert.every(hasWireId)) {
    return null;
  }
  const { removeIds } = value;
  if (removeIds !== undefined && !isStringList(removeIds)) return null;
  return { upsert: value.upsert, ...(removeIds ? { removeIds } : {}) };
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export function readWireLiveTurnDelta(value: unknown): LiveTurnDelta | null {
  if (!isRecord(value)) return null;
  const { turnId, removeStepIds, startedAt } = value;
  if (typeof turnId !== "string" || turnId.length === 0) return null;
  const upsertSteps = readWireSteps(value.upsertSteps);
  if (!upsertSteps) return null;
  if (removeStepIds !== undefined && !isStringList(removeStepIds)) return null;
  if (startedAt !== undefined && typeof startedAt !== "number") return null;
  const fields: Record<string, unknown> = {};
  for (const [key, accepts] of Object.entries(DELTA_FIELDS)) {
    const field = value[key];
    if (field === undefined) continue;
    if (field !== null && !accepts(field)) return null;
    fields[key] = field;
  }
  return {
    ...fields,
    turnId,
    upsertSteps,
    ...(removeStepIds ? { removeStepIds } : {}),
    ...(startedAt !== undefined ? { startedAt } : {})
  };
}

/**
 * The transcript after a full frame of the chat already shown (Swift
 * `AgentStateMerge.messagesApplyingFrame`). The frame carries only the newest
 * window and is authoritative from its first row on; older local rows (loaded
 * pages, accumulated deltas) stay when they reach into that window. A frame
 * without rows keeps them while it says older ones exist.
 */
export function applyWireFrameMessages(
  local: WireMessage[],
  incoming: WireMessage[],
  olderAvailable: boolean
): WireMessage[] {
  const first = incoming[0];
  if (!first) return olderAvailable ? local : incoming;
  const windowStart = incoming.reduce((min, row) => Math.min(min, row.order), first.order);
  const incomingIds = new Set(incoming.map((row) => row.id));
  const reaches = local.some((row) => row.order >= windowStart || incomingIds.has(row.id));
  if (!reaches) return incoming;
  const older = local.filter((row) => row.order < windowStart && !incomingIds.has(row.id));
  return older.length > 0 ? [...older, ...incoming] : incoming;
}
