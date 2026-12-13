/**
 * `@agent` in a chat composer (design D10): the agent catalog the palette
 * completes, and the send that starts a run chat of that agent instead of
 * messaging the open chat. The composer's attachments ride along as the run's
 * first message. The runtime saves a display-only "started" notice into the
 * chat the user typed in (`fromSessionId`), which the transcript renders; the
 * only client state is the transient "Starting…" until that notice arrives.
 * The runtime owns the catalog and the run (`application/agents-api.ts`).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createAgentsApi, type AgentsApi } from "../application/agents-api.js";
import type { ChatStore, SendMessageResult } from "../application/chat-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { parseAgentMention } from "../domain/agent-mention.js";
import type { AgentListing, AgentView } from "../domain/agents.js";
import type { ComposerSendResult } from "../features/chat/composer-types.js";
import { openRunChat, runProjectIdOf } from "./use-agents-commands.js";
import type { PreparedSend } from "./use-attachment-commands.js";

/** The composer's attachment drafts, as the normal send reads and settles them. */
export interface MentionAttachments {
  prepareSend: () => PreparedSend | Promise<PreparedSend>;
  settleSend: (ids: readonly string[], result: SendMessageResult) => void;
}

export interface ChatAgentMentions {
  agents: readonly AgentView[];
  /** The agent being started from the open chat ("Starting…" card), until the notice shows. */
  starting: { title: string } | null;
  /** A send that starts an agent resolves to its result; null = not an `@agent` message. */
  intercept: (text: string, attachments?: MentionAttachments) => Promise<ComposerSendResult> | null;
  /** Opens the run chat a "started" notice names; resolves to an error message, null on success. */
  openStarted: (sessionId: string, title: string) => Promise<string | null>;
}

export interface ChatAgentMentionsInput {
  chatStore: ChatStore;
  ready: boolean;
  /** The runtime's `agentsStatus` scalar: the catalog reloads when it moves. */
  statusValue: unknown;
  focusedSessionId: string | null;
  activeProjectId: string | null;
  projects: readonly ChatProjectSummary[];
  selectSession: (id: string) => Promise<void>;
  openChatProject: (root: string, name: string) => void;
}

const NO_AGENTS: readonly AgentView[] = [];

/**
 * `listAgents` while connected, again whenever the runtime's agent status
 * moves. A catalog belongs to the project it was asked for: after a project
 * switch the old one is never offered, not even while the new one loads.
 */
function useAgentCatalog(
  api: AgentsApi,
  ready: boolean,
  statusValue: unknown,
  activeProjectId: string | null
): AgentListing | null {
  const [loaded, setLoaded] = useState<{
    projectId: string | null;
    listing: AgentListing;
  } | null>(null);
  useEffect(() => {
    if (!ready) return;
    let stale = false;
    void api.list(null).then((result) => {
      if (!stale && result.ok) setLoaded({ projectId: activeProjectId, listing: result.value });
    });
    return () => {
      stale = true;
    };
  }, [api, ready, statusValue, activeProjectId]);
  return loaded !== null && loaded.projectId === activeProjectId ? loaded.listing : null;
}

export function useChatAgentMentions(input: ChatAgentMentionsInput): ChatAgentMentions {
  const { chatStore, ready, statusValue, focusedSessionId, activeProjectId } = input;
  const api = useMemo(
    () =>
      createAgentsApi((method, params, options) => chatStore.executeRaw(method, params, options)),
    [chatStore]
  );
  const listing = useAgentCatalog(api, ready, statusValue, activeProjectId);
  const agents = listing?.agents ?? NO_AGENTS;
  const [starting, setStarting] = useState<{
    title: string;
    originSessionId: string | null;
  } | null>(null);
  const latest = useRef(input);
  latest.current = input;
  const listingRef = useRef(listing);
  listingRef.current = listing;

  const intercept = useCallback(
    (text: string, attachments?: MentionAttachments): Promise<ComposerSendResult> | null => {
      const mention = parseAgentMention(text, listingRef.current?.agents ?? NO_AGENTS);
      if (!mention) return null;
      const { agent, extraText } = mention;
      const originSessionId = latest.current.focusedSessionId;
      const start = (prepared: PreparedSend): Promise<ComposerSendResult> | ComposerSendResult => {
        if (!prepared.ok) return { ok: false, queued: false, reason: prepared.reason };
        setStarting({ title: agent.title, originSessionId });
        return api
          .run({
            name: agent.name,
            projectId: listingRef.current?.projectId ?? null,
            extraText,
            attachments: prepared.ids,
            fromSessionId: originSessionId
          })
          .then((result): ComposerSendResult => {
            setStarting(null);
            const settled: SendMessageResult = result.ok
              ? { ok: true, queued: false }
              : { ok: false, queued: false, reason: result.error };
            attachments?.settleSend(prepared.ids, settled);
            return settled;
          });
      };
      // Admitting the composer's provisional reference is asynchronous; a plain list of ids is not.
      const prepared = attachments?.prepareSend() ?? { ok: true as const, ids: [] };
      return Promise.resolve(prepared instanceof Promise ? prepared.then(start) : start(prepared));
    },
    [api]
  );

  const openStarted = useCallback(
    async (sessionId: string, title: string): Promise<string | null> => {
      const current = latest.current;
      const agent = listingRef.current?.agents.find(
        (entry) => entry.title === title || entry.name === title
      );
      const target = agent ? runProjectIdOf(agent, listingRef.current, current.projects) : null;
      return openRunChat({ ...current, leave: () => {} }, sessionId, target);
    },
    []
  );

  return {
    agents,
    starting: starting && starting.originSessionId === focusedSessionId ? starting : null,
    intercept,
    openStarted
  };
}
