/**
 * Wire-delta merge plane for the chat transcript.
 *
 * Authority: `packages/runtime/src/ipc/messages-delta.ts` (`MessagesDelta`
 * merge) and `ipc/live-turn-delta.ts` (`LiveTurnDelta` merge). This module
 * mirrors that merge behavior for the web bundle — the runtime stays the
 * validation owner, and the stream-ordering policy lives in
 * `chat-stream-reducer.ts`. Follow-up: consume the canonical types through
 * the planned browser-safe runtime surface instead of mirroring.
 */
import { isRecord } from "../domain/is-record.js";

export interface WireMessage {
  id: string;
  order: number;
  [key: string]: unknown;
}

export interface WireTurnStep {
  id: string;
  [key: string]: unknown;
}

export interface WireLiveTurn {
  turnId: string;
  steps: WireTurnStep[];
  startedAt: number;
  collapseSummary?: string;
  groups?: unknown[];
  filesChanged?: unknown;
  [key: string]: unknown;
}

export interface MessagesDelta {
  upsert: WireMessage[];
  removeIds?: string[];
}

export interface LiveTurnDelta {
  turnId: string;
  upsertSteps: WireTurnStep[];
  removeStepIds?: string[];
  collapseSummary?: string | null;
  /** Replaces the turn's groups; `null` clears them. */
  groups?: unknown[] | null;
  filesChanged?: unknown;
  startedAt?: number;
}

export function hasWireId(value: unknown): value is { id: string } {
  return isRecord(value) && typeof value.id === "string" && value.id.length > 0;
}

export function readWireLiveTurn(value: unknown): WireLiveTurn | null | "malformed" {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) return "malformed";
  if (typeof value.turnId !== "string" || value.turnId.length === 0) return "malformed";
  if (!Array.isArray(value.steps)) return "malformed";
  const steps: WireTurnStep[] = [];
  for (const step of value.steps) {
    if (!hasWireId(step)) return "malformed";
    steps.push(step as WireTurnStep);
  }
  return {
    ...(value as Record<string, unknown>),
    turnId: value.turnId,
    steps,
    startedAt: typeof value.startedAt === "number" ? value.startedAt : 0
  } as WireLiveTurn;
}

export function readWireMessagesDelta(value: unknown): MessagesDelta | null {
  if (!isRecord(value) || !Array.isArray(value.upsert)) return null;
  const upsert: WireMessage[] = [];
  for (const item of value.upsert) {
    if (!hasWireId(item)) return null;
    const order = (item as { order?: unknown }).order;
    upsert.push({
      ...(item as Record<string, unknown>),
      id: item.id,
      order: typeof order === "number" ? order : Number.POSITIVE_INFINITY
    } as WireMessage);
  }
  if (value.removeIds !== undefined) {
    if (!Array.isArray(value.removeIds) || value.removeIds.some((id) => typeof id !== "string")) {
      return null;
    }
  }
  return {
    upsert,
    ...(Array.isArray(value.removeIds) ? { removeIds: value.removeIds as string[] } : {})
  };
}

export function readWireLiveTurnDelta(value: unknown): LiveTurnDelta | null {
  if (!isRecord(value)) return null;
  if (typeof value.turnId !== "string" || value.turnId.length === 0) return null;
  if (!Array.isArray(value.upsertSteps)) return null;
  const upsertSteps: WireTurnStep[] = [];
  for (const step of value.upsertSteps) {
    if (!hasWireId(step)) return null;
    upsertSteps.push(step as WireTurnStep);
  }
  if (
    value.removeStepIds !== undefined &&
    (!Array.isArray(value.removeStepIds) ||
      value.removeStepIds.some((id) => typeof id !== "string"))
  ) {
    return null;
  }
  if (
    value.collapseSummary !== undefined &&
    value.collapseSummary !== null &&
    typeof value.collapseSummary !== "string"
  ) {
    return null;
  }
  if (value.groups !== undefined && value.groups !== null && !Array.isArray(value.groups)) {
    return null;
  }
  if (value.startedAt !== undefined && typeof value.startedAt !== "number") return null;
  return {
    turnId: value.turnId,
    upsertSteps,
    ...(Array.isArray(value.removeStepIds)
      ? { removeStepIds: value.removeStepIds as string[] }
      : {}),
    ...(value.collapseSummary !== undefined
      ? { collapseSummary: value.collapseSummary as string | null }
      : {}),
    ...(value.groups !== undefined ? { groups: value.groups as unknown[] | null } : {}),
    ...(value.filesChanged !== undefined ? { filesChanged: value.filesChanged } : {}),
    ...(typeof value.startedAt === "number" ? { startedAt: value.startedAt } : {})
  };
}

export function applyWireMessagesDelta(
  messages: WireMessage[],
  delta: MessagesDelta
): WireMessage[] {
  let next = messages;
  if (delta.removeIds && delta.removeIds.length > 0) {
    const remove = new Set(delta.removeIds);
    next = next.filter((message) => !remove.has(message.id));
  }
  if (delta.upsert.length === 0) return next;
  next = [...next];
  for (const message of delta.upsert) {
    const index = next.findIndex((row) => row.id === message.id);
    if (index >= 0) {
      next[index] = message;
      continue;
    }
    const insertAt = next.findIndex((row) => row.order > message.order);
    if (insertAt >= 0) next.splice(insertAt, 0, message);
    else next.push(message);
  }
  return next;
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

/** Mirrors runtime `applyLiveTurnDelta`: a new `turnId` starts from an empty base. */
export function applyWireLiveTurnDelta(
  current: WireLiveTurn | null,
  delta: LiveTurnDelta
): WireLiveTurn {
  const base: WireLiveTurn =
    current && current.turnId === delta.turnId
      ? current
      : {
          turnId: delta.turnId,
          steps: [],
          startedAt: delta.startedAt ?? 0
        };
  let steps = base.steps;
  if (delta.removeStepIds && delta.removeStepIds.length > 0) {
    const remove = new Set(delta.removeStepIds);
    steps = steps.filter((step) => !remove.has(step.id));
  }
  if (delta.upsertSteps.length > 0) {
    steps = [...steps];
    for (const step of delta.upsertSteps) {
      const index = steps.findIndex((row) => row.id === step.id);
      if (index >= 0) steps[index] = step;
      else steps.push(step);
    }
  }
  const next: WireLiveTurn = {
    ...base,
    steps,
    startedAt: delta.startedAt ?? base.startedAt
  };
  if (delta.collapseSummary !== undefined) {
    if (delta.collapseSummary === null) delete next.collapseSummary;
    else next.collapseSummary = delta.collapseSummary;
  }
  if (delta.groups !== undefined) {
    if (delta.groups === null) delete next.groups;
    else next.groups = delta.groups;
  }
  if (delta.filesChanged !== undefined) {
    if (delta.filesChanged === null) delete next.filesChanged;
    else next.filesChanged = delta.filesChanged;
  }
  return next;
}
