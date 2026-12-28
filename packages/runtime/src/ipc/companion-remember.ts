// ── What a phone may "always allow" ──────────────────────────────────────
// The phone's approval chip offers what the Mac's chip offers: a remembered
// folder, an offered settings rule, command prefixes, an MCP tool. Each target
// comes from the pending ask the runtime parked — the phone confirms an offer,
// it never names one. The phone reads the ask with its folders as labels
// (`companion-snapshot.ts`), so a label is mapped back to the absolute value HERE,
// from the ask itself; an absolute path a phone sends matches no label.
import type { AgentState } from "../contracts/agent-state.js";
import { isRecord } from "../utils/unknown-record.js";
import { IpcRequestError } from "./ipc-request-error.js";
import {
  companionPathLabel,
  scrubPathString,
  type CompanionPathScope
} from "./companion-path-scrub.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

type PendingAsk = NonNullable<AgentState["pendingPermission"]>;

/** The asks parked right now: the action's chat first, then every other live chat. */
function pendingAsks(deps: Pick<IpcServerDeps, "liveSessionStores" | "store">): PendingAsk[] {
  const stores = [deps.store, ...(deps.liveSessionStores?.() ?? [])];
  return stores.flatMap((store) => {
    const ask = store.getState().pendingPermission;
    return ask ? [ask] : [];
  });
}

/**
 * The Mac's chip offers nothing for a safety-flagged command (secret writes included)
 * or a dry-run question; the phone's offers nothing either.
 */
function offersRemember(ask: PendingAsk): boolean {
  return !ask.safetyLevel && !ask.dryRun;
}

function isAbsoluteLike(value: string): boolean {
  return /^(\/|\\\\|file:\/\/|[A-Za-z]:[\\/])/u.test(value);
}

/**
 * `resolvePermission` as the runtime applies it: a remember target the phone sent as the
 * label it saw becomes the ask's own absolute value; anything the ask did not offer
 * (or the phone phrased as a path) is dropped, so the answer applies once.
 */
export function translateCompanionResolvePermission(
  deps: Pick<IpcServerDeps, "liveSessionStores" | "store">,
  scope: CompanionPathScope,
  params: unknown
): unknown {
  if (!isRecord(params)) return params;
  const { rememberPathPrefix, rememberRule, ...kept } = params;
  const toolCallId = typeof kept.toolCallId === "string" ? kept.toolCallId : "";
  if (kept.allowed !== true || !toolCallId) return kept;
  const ask = pendingAsks(deps).find((candidate) => candidate.toolCallId === toolCallId);
  if (!ask || !offersRemember(ask)) return kept;
  const out: Record<string, unknown> = { ...kept };
  if (
    typeof rememberPathPrefix === "string" &&
    ask.rememberPathPrefix !== undefined &&
    !isAbsoluteLike(rememberPathPrefix) &&
    rememberPathPrefix === companionPathLabel(ask.rememberPathPrefix, scope)
  ) {
    out.rememberPathPrefix = ask.rememberPathPrefix;
  }
  if (
    typeof rememberRule === "string" &&
    ask.rememberRule !== undefined &&
    rememberRule === scrubPathString(ask.rememberRule.rule, scope)
  ) {
    out.rememberRule = ask.rememberRule.rule;
  }
  return out;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.flatMap((item) => (typeof item === "string" && item.trim() ? [item.trim()] : []))
    : [];
}

function refuse(message: string): never {
  throw new IpcRequestError(403, `Method not allowed for companion client: ${message}`);
}

function offeredPrefixes(ask: PendingAsk): string[] {
  return [...(ask.suggestedPrefixes ?? []), ...(ask.programPrefixes ?? [])];
}

/**
 * `addAllowedCommands` as the runtime applies it: for the project of the ask the
 * phone answers, unless the phone names every project. A phone app that sends no
 * scope showed a choice that never said how far it reaches.
 */
export function translateCompanionAllow(
  deps: Pick<IpcServerDeps, "liveSessionStores" | "store">,
  params: unknown
): unknown {
  if (!isRecord(params) || params.scope === "global") return params;
  const prefixes = stringList(params.prefixes);
  const offering = pendingAsks(deps)
    .filter(offersRemember)
    .filter((ask) => prefixes.every((prefix) => offeredPrefixes(ask).includes(prefix)));
  const ask =
    offering.find((candidate) => candidate.toolCallId === params.toolCallId) ?? offering[0];
  return { prefixes, scope: "project", ...(ask ? { toolCallId: ask.toolCallId } : {}) };
}

/**
 * `addAllowedCommands` / `allowMcpTools` from a phone: only what a parked ask offers.
 * Command prefixes must be among an ask's `suggestedPrefixes` or `programPrefixes`; MCP tool names must be the
 * tool an ask is parked on, which offered no prefixes (the Mac chip's two cases).
 */
export function assertCompanionRememberAllowed(
  deps: Pick<IpcServerDeps, "liveSessionStores" | "store">,
  method: string,
  params: unknown
): void {
  if (method !== "addAllowedCommands" && method !== "allowMcpTools") return;
  const input = isRecord(params) ? params : {};
  const asks = pendingAsks(deps).filter(offersRemember);
  if (method === "addAllowedCommands") {
    const prefixes = stringList(input.prefixes);
    const offered = asks.flatMap(offeredPrefixes);
    if (prefixes.length === 0 || !prefixes.every((prefix) => offered.includes(prefix))) {
      refuse("addAllowedCommands may only confirm the command prefixes of the pending ask");
    }
    return;
  }
  const toolNames = stringList(input.toolNames);
  const offered = asks.flatMap((ask) =>
    (ask.suggestedPrefixes ?? []).length === 0 && !ask.forced ? [ask.toolName] : []
  );
  if (toolNames.length === 0 || !toolNames.every((name) => offered.includes(name))) {
    refuse("allowMcpTools may only confirm the tool of the pending ask");
  }
}
