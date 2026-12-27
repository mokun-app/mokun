// ── Start lanes per model endpoint ──────────────────────────────────────────
// A local server with one decode slot evicts a chat's prompt cache whenever a
// second chat talks to it. The launcher therefore lets an unattended start wait
// while another agent run or a generating chat holds the same endpoint
// (`decideRunStart`, the run policy's verdict). This keeps the facts: who holds
// which endpoint, and what the endpoint's serving class says. The scheduler's
// due occurrence is the record of a start that waits.
import { servingEndpointKey, servingLane } from "../../provider/serving-slots.js";
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import type { RunLaneFacts } from "./run-policy.js";

import type { AgentRunLedger } from "./agent-run-ledger.js";
import type { AppSettings } from "../../settings/app-settings.js";
import type { LiveChats, ModelEndpoints } from "./run-host-views.js";

/** What the lane reads of its host: the settings that name the endpoint, the open chats and the model server. */
export interface LaneHost {
  settings: AppSettings;
  sessionHost: LiveChats;
  modelEndpoints: ModelEndpoints;
}

interface Connection {
  provider: string;
  baseUrl: string;
  apiKey: string;
}

function connectionOf(ctx: LaneHost, provider: string | undefined): Connection {
  const name = provider || ctx.settings.provider || "";
  const connection = ctx.modelEndpoints.connectionInfo(
    { ...ctx.settings, provider: name },
    { redact: false }
  );
  return { provider: name, baseUrl: connection.baseUrl, apiKey: connection.apiKey };
}

/** The endpoint a run of this agent talks to; undefined when the provider names none. */
export function endpointOf(
  ctx: LaneHost,
  entry: Pick<AgentCatalogEntry, "model">
): string | undefined {
  const { baseUrl } = connectionOf(ctx, entry.model?.provider);
  return baseUrl ? servingEndpointKey(baseUrl) : undefined;
}

/**
 * Who holds an endpoint right now, per runtime: starts in their preflight
 * (in the order they arrived, so of two racing starts the first one wins) and
 * the model runs that started. A run is held while the ledger says it runs;
 * what settled drops out when it is next looked at.
 */
export class LaneBook {
  private readonly reserved = new Map<string, string | undefined>();
  private readonly running = new Map<string, string>();

  reserve(key: string, endpoint: string | undefined): void {
    this.reserved.set(key, endpoint);
  }

  /** A start in its preflight, whatever it will run. */
  has(key: string): boolean {
    return this.reserved.has(key);
  }

  release(key: string): void {
    this.reserved.delete(key);
  }

  /** Any start still before its run exists. */
  starting(): boolean {
    return this.reserved.size > 0;
  }

  hold(sessionId: string, endpoint: string | undefined): void {
    if (endpoint) this.running.set(sessionId, endpoint);
  }

  /** A start that arrived before `key` or a running model run on `endpoint`. */
  holderOn(endpoint: string, key: string, ledger: Pick<AgentRunLedger, "get">): string | undefined {
    for (const [other, at] of this.reserved) {
      if (other === key) break;
      if (at === endpoint) return other;
    }
    for (const [sessionId, at] of this.running) {
      if (ledger.get(sessionId)?.status === "running") {
        if (at === endpoint) return sessionId;
      } else {
        this.running.delete(sessionId);
      }
    }
    return undefined;
  }
}

const books = new WeakMap<object, LaneBook>();

export function laneBook(ctx: object): LaneBook {
  const found = books.get(ctx);
  if (found) return found;
  const book = new LaneBook();
  books.set(ctx, book);
  return book;
}

/** A chat that is not an agent run and generates on `endpoint`: the user is waiting on it. */
export function generatingChatOn(
  ctx: LaneHost,
  endpoint: string,
  ledger: Pick<AgentRunLedger, "active">
): string | undefined {
  const runs = new Set(ledger.active().map((run) => run.sessionId));
  for (const scope of ctx.sessionHost.liveScopes()) {
    const state = scope.store.getState();
    if (runs.has(scope.sessionId) || !state.generating) continue;
    const { baseUrl } = connectionOf(ctx, state.activeProvider);
    if (baseUrl && servingEndpointKey(baseUrl) === endpoint) return scope.sessionId;
  }
  return undefined;
}

/** How many chats outside the agent runs generate, for the signal that one stopped. */
export function generatingChatCount(
  ctx: Pick<LaneHost, "sessionHost">,
  ledger: Pick<AgentRunLedger, "active">
): number {
  const runs = new Set(ledger.active().map((run) => run.sessionId));
  return ctx.sessionHost
    .liveScopes()
    .filter((scope) => !runs.has(scope.sessionId) && scope.store.getState().generating).length;
}

/**
 * The facts the run policy needs for an unattended start of `entry`. The
 * endpoint's slot count is asked of the server (cached by its owner); an
 * endpoint that does not answer is the preflight's business, not the lane's.
 */
export async function laneFacts(
  ctx: LaneHost,
  input: { entry: Pick<AgentCatalogEntry, "model">; key: string; ledger: AgentRunLedger }
): Promise<RunLaneFacts> {
  const pick = connectionOf(ctx, input.entry.model?.provider);
  if (!pick.baseUrl) return { gated: false };
  const serving = await ctx.modelEndpoints.servingSlots(pick);
  if (!servingLane(serving).gated) return { gated: false };
  const endpoint = servingEndpointKey(pick.baseUrl);
  const run = laneBook(ctx).holderOn(endpoint, input.key, input.ledger);
  const chat = generatingChatOn(ctx, endpoint, input.ledger);
  return { gated: true, ...(run ? { runOnLane: run } : {}), ...(chat ? { chatOnLane: chat } : {}) };
}
