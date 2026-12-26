import type { LoopTurnContext } from "../orchestrator/loop-turn/loop-turn-context.js";
import { formatOccupancyTailNotice } from "../greenfield-task-detection.js";
import type { WorkspaceOccupancy } from "../task-harness/task-harness-types.js";
import { countPendingTodos, type TodoTailHost } from "../orchestrator/todo-tail-reminder.js";
import { HARNESS_SCRATCH_PREFIX } from "../../workspace/harness-owned-paths.js";
import { openSessionScratch, sessionScratchRel } from "../../sessions/session-scratch.js";
import {
  listLiveSessionPeers,
  type LiveSessionPeer
} from "../../tools/workspace-write/session-write-conflict.js";

/** @provenance cap — names enough of a peer's files to place it; the rest is a count. */
const PEER_PATHS_SHOWN = 8;

/**
 * Session facts the model cannot read elsewhere: an existing tree (no
 * greenfield invention), open todos, this session's scratch folder and the
 * other live sessions in the same checkout. File counts, verify status and slice
 * position are not restated — `[AUTO VERIFY]` and the plan own them, and a
 * changing line would be written into history again on every edit.
 */
export function formatSessionContextTail(
  loopCtx: Pick<LoopTurnContext, "responseMode" | "taskHarness">,
  options?: {
    todoPendingCount?: number;
    occupancy?: WorkspaceOccupancy;
    sessionId?: string;
    peers?: readonly LiveSessionPeer[];
    /** The session tools on this run's wire; the peer line names only these. */
    sessionTools?: ReadonlySet<string>;
  }
): string | undefined {
  if (loopCtx.responseMode === "chat") return undefined;
  const occupancy = options?.occupancy ?? loopCtx.taskHarness.occupancy;
  const lines: string[] = [];
  const occupancyLine = formatOccupancyTailNotice(occupancy);
  if (occupancyLine) lines.push(occupancyLine);
  if ((options?.todoPendingCount ?? 0) > 0) lines.push("todos: pending");
  const sessionId = options?.sessionId?.trim();
  if (sessionId) {
    lines.push(
      `scratch: \`${sessionScratchRel(sessionId)}/\` is this session's own scratch folder, cleared when the chat closes (no need to delete it); other sessions share \`${HARNESS_SCRATCH_PREFIX}/\`.`
    );
  }
  const peers = options?.peers ?? [];
  for (const peer of peers) lines.push(formatPeerLine(peer));
  const reach = peers.length > 0 ? peerReachLine(options?.sessionTools ?? new Set()) : undefined;
  if (reach) lines.push(reach);
  return lines.length > 0 ? ["## SESSION CONTEXT (harness)", ...lines].join("\n") : undefined;
}

/** The session tools a peer is reached with, in the order the line names them. */
const PEER_REACH_TOOLS = ["send_session_message", "read_session", "session"] as const;

/**
 * How to work with the peers instead of around them: tell one when its change
 * breaks this session's build or tests or before editing a file it changed,
 * and read what it is doing rather than rebuild its state.
 */
function peerReachLine(offered: ReadonlySet<string>): string | undefined {
  const front = offered.has("session");
  const tell =
    front || offered.has("send_session_message")
      ? `${front ? "session action=send" : "send_session_message"} to its id when its change breaks your build or tests, or before you change a file it changed (say what you saw; it answers in a later message)`
      : undefined;
  const read =
    front || offered.has("read_session")
      ? `${front ? "session action=read" : "read_session"} with its id shows what it is doing and the errors it saw`
      : undefined;
  const parts = [tell, read].filter((part): part is string => part !== undefined);
  return parts.length > 0 ? `[PARALLEL SESSION] reach it: ${parts.join("; ")}.` : undefined;
}

function formatPeerLine(peer: LiveSessionPeer): string {
  const head = `[PARALLEL SESSION] another live session (id \`${peer.sessionId}\`) works in this same checkout`;
  if (peer.paths.length === 0) return `${head}; it has not changed files yet.`;
  const shown = peer.paths.slice(0, PEER_PATHS_SHOWN).map((rel) => `\`${rel}\``);
  const more = peer.paths.length - shown.length;
  return `${head}; files it changed: ${shown.join(", ")}${more > 0 ? ` and ${more} more` : ""}.`;
}

/**
 * The peers the tail shows: read again each turn, but the earlier list (with
 * its file lists) is kept while the same sessions are live, so a peer's writes
 * do not rewrite the tail on every edit. A session that starts or ends after
 * this run began changes the set and the tail with it.
 */
function currentPeers(
  shown: readonly LiveSessionPeer[] | undefined,
  sessionId: string
): LiveSessionPeer[] {
  const live = listLiveSessionPeers(sessionId);
  if (!shown) return live;
  const ids = (peers: readonly LiveSessionPeer[]) =>
    peers
      .map((peer) => peer.sessionId)
      .sort()
      .join("\n");
  return ids(shown) === ids(live) ? [...shown] : live;
}

export function resolveSessionContextTail(
  loopCtx: Pick<
    LoopTurnContext,
    "bootstrapRecord" | "responseMode" | "taskHarness" | "workplanScope"
  >,
  host: TodoTailHost
): string | undefined {
  const sessionId = loopCtx.workplanScope.sessionId;
  if (sessionId) {
    loopCtx.bootstrapRecord.freezeLiveSessionPeers(
      currentPeers(loopCtx.bootstrapRecord.liveSessionPeers, sessionId)
    );
  }
  if (sessionId && loopCtx.responseMode !== "chat") {
    openSessionScratch(loopCtx.workplanScope.workspaceRoot, sessionId);
  }
  return formatSessionContextTail(loopCtx, {
    todoPendingCount: countPendingTodos(host),
    sessionId,
    peers: loopCtx.bootstrapRecord.liveSessionPeers ?? [],
    sessionTools: new Set(
      host.registry
        .all()
        .map((tool) => tool.name)
        .filter((name) => (PEER_REACH_TOOLS as readonly string[]).includes(name))
    )
  });
}
