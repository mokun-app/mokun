/**
 * `mokun://agent/run?name=…&project=…&text=…` from outside the app: finds the
 * agent, asks whether such a link may start it (remembered on this machine per
 * project or workspace and definition; a link with text always asks), then runs it with `external: true` and opens the run chat.
 * Links wait until the runtime is connected. The runtime owns the run and its
 * permissions; the shell only forwards the URL (`deep-link-bridge.ts`). A chat project's or
 * app-wide agent never starts in the code workspace: with a code project in front the link
 * is resolved and started through the background chat-space runtime (`agent-chat-space-run.ts`).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createAgentsApi, type AgentsApi } from "../application/agents-api.js";
import {
  allowLink,
  consentKey,
  isLinkAllowed,
  linkScope
} from "../application/agent-link-consent.js";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { defaultStorage, type StorageLike } from "../application/storage.js";
import {
  linkNeedsTrust,
  linkProjectId,
  parseAgentRunLink,
  type AgentRunLink
} from "../domain/agent-deep-link.js";
import { needsTrustProblem } from "../domain/agent-inbox.js";
import type { AgentView } from "../domain/agents.js";
import { uiText } from "../i18n/ui-text.js";
import {
  createDeepLinkBridge,
  deepLinkBridgeAvailable,
  type DeepLinkBridge
} from "../infrastructure/tauri/deep-link-bridge.js";
import {
  belongsToChatSpace,
  chatSpaceNotice,
  startPorts,
  startRouted
} from "./agent-chat-space-run.js";
import { openRunChat, runProjectIdOf } from "./use-agents-commands.js";

export interface AgentDeepLinkInput {
  enabled: boolean;
  chatStore: ChatStore;
  view: ShellChatView;
  projects: readonly ChatProjectSummary[];
  activeProjectId: string | null;
  /** A code project is in front: the runtime serving the page is a code runtime. */
  codeInFront: boolean;
  /** The Code workspace being served: the scope of a link when no chat project is named. */
  workspaceRoot: string;
  selectSession: (id: string) => Promise<void>;
  openChatProject: (root: string, name: string) => void;
  leave: () => void;
  /** Opens the editor of an agent of the served project (its trust card); another project is switched to first. */
  reviewAgent?: ((name: string) => void) | undefined;
  /** Tests inject the shell's side and the client-local storage. */
  bridge?: DeepLinkBridge | null;
  storage?: StorageLike | null;
}

/** A link waiting for the user's yes. */
export interface PendingAgentLink {
  agent: AgentView;
  text: string | undefined;
  /** The agent's powers are not trusted: the answer is "Review and trust", not a start. */
  needsTrust: boolean;
}

export interface AgentDeepLink {
  /** Asks whether the link may start this agent (first time per agent). */
  pending: PendingAgentLink | null;
  /** Why a link did not start anything (no such agent, the runtime refused). */
  notice: string | null;
  confirm: () => void;
  cancel: () => void;
  dismissNotice: () => void;
  /** The same alert for a failure that has no screen of its own (a tray click). */
  showNotice: (message: string) => void;
}

interface Resolved {
  agent: AgentView;
  projectId: string | null;
  link: AgentRunLink;
  /** The consent key of this definition in its resolved project or workspace. */
  key: string;
  /** Its powers are not trusted: "Review and trust" instead of a start. */
  needsTrust: boolean;
  /** The agent belongs to the chat space (found there, or named by a chat project). */
  chatSpace: boolean;
}

/**
 * Opens an agent's trust card. The editor lists the served project's agents,
 * so another project is switched to first and the card opens once it is served.
 */
function useReviewInProject(
  latest: { current: AgentDeepLinkInput },
  setNotice: (notice: string) => void
): (resolved: Resolved) => void {
  const waiting = useRef<{ name: string; projectId: string } | null>(null);
  const served = latest.current.activeProjectId;
  useEffect(() => {
    const target = waiting.current;
    if (!target || target.projectId !== served) return;
    waiting.current = null;
    latest.current.reviewAgent?.(target.name);
  }, [served, latest]);
  return useCallback(
    (resolved) => {
      const current = latest.current;
      const { projectId } = resolved;
      if (projectId === null || projectId === current.activeProjectId) {
        current.reviewAgent?.(resolved.agent.name);
        return;
      }
      const project = current.projects.find((entry) => entry.id === projectId);
      if (!project?.workspaceRoot) {
        setNotice(uiText("agents.deepLink.notFound", { name: resolved.agent.name }));
        return;
      }
      waiting.current = { name: resolved.agent.name, projectId };
      current.openChatProject(project.workspaceRoot, project.name);
    },
    [latest, setNotice]
  );
}

/** What a link resolved to: the agent to ask about, or why there is none. */
async function resolveLink(
  api: AgentsApi,
  input: AgentDeepLinkInput,
  link: AgentRunLink
): Promise<(Omit<Resolved, "key"> & { scope: ReturnType<typeof linkScope> }) | { notice: string }> {
  const target = linkProjectId(link.project, input.projects);
  const wanted = target ?? link.project ?? null;
  const find = (listed: Awaited<ReturnType<AgentsApi["list"]>>): AgentView | undefined =>
    listed.ok
      ? listed.value.agents.find((entry) => entry.name.toLowerCase() === link.name.toLowerCase())
      : undefined;
  // A code runtime does not hold a chat project's agents: one the link names is read from the
  // background chat-space runtime, and so is one the workspace has no agent of that name for.
  const back = input.codeInFront ? startPorts(api).background : null;
  const chatFirst = back !== null && target !== null;
  let listed = await (chatFirst ? back : api).list(wanted);
  let agent = find(listed);
  let chatSpace = chatFirst;
  if (!agent && back !== null && !chatFirst) {
    const fromChat = await back.list(wanted);
    if (find(fromChat)) {
      listed = fromChat;
      agent = find(fromChat);
      chatSpace = true;
    }
  }
  if (!listed.ok || !agent) {
    return {
      notice: listed.ok ? uiText("agents.deepLink.notFound", { name: link.name }) : listed.error
    };
  }
  const projectId = agent.projectId ?? listed.value.projectId;
  return {
    agent,
    projectId,
    link,
    scope: linkScope(agent, projectId, input.workspaceRoot),
    // Untrusted powers never start from a link, remembered consent or not.
    needsTrust: linkNeedsTrust(agent),
    chatSpace: chatSpace || belongsToChatSpace(agent, listed.value.projectId)
  };
}

/** Feeds the shell's links into `queue`; they are handled at once while the runtime is connected. */
function useLinkSubscription(
  bridge: DeepLinkBridge | null,
  latest: { current: AgentDeepLinkInput },
  queue: { current: string[] },
  drain: () => void
): void {
  useEffect(() => {
    if (!bridge) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void bridge
      .subscribe((url) => {
        queue.current.push(url);
        if (latest.current.view.connection === "ready") drain();
      })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch((error: unknown) => console.warn("[deep-link] cannot listen", error));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [bridge, drain, latest, queue]);
}

export function useAgentDeepLink(input: AgentDeepLinkInput): AgentDeepLink {
  const { enabled, chatStore, view } = input;
  const api = useMemo(
    () =>
      createAgentsApi((method, params, options) => chatStore.executeRaw(method, params, options)),
    [chatStore]
  );
  const bridge = useMemo(
    () => input.bridge ?? (enabled && deepLinkBridgeAvailable() ? createDeepLinkBridge() : null),
    [enabled, input.bridge]
  );
  const storage = useMemo(() => input.storage ?? defaultStorage(), [input.storage]);
  const latest = useRef(input);
  latest.current = input;
  const ready = view.connection === "ready";
  const queue = useRef<string[]>([]);
  // Links asking in turn: a second link waits behind the first instead of replacing its question.
  const awaiting = useRef<Resolved[]>([]);
  const [pending, setPending] = useState<PendingAgentLink | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const publish = useCallback(() => {
    const head = awaiting.current[0];
    setPending(
      head ? { agent: head.agent, text: head.link.text, needsTrust: head.needsTrust } : null
    );
  }, []);

  const start = useCallback(
    async (resolved: Resolved): Promise<void> => {
      const { agent, projectId, link } = resolved;
      const routed = await startRouted(
        startPorts(api),
        {
          name: agent.name,
          projectId,
          ...(link.text ? { extraText: link.text } : {}),
          external: true
        },
        { codeInFront: latest.current.codeInFront, chatSpaceAgent: resolved.chatSpace },
        agent.title
      );
      if (routed.kind === "failed") {
        // The agent changed under us: the way out is the trust card, not a dead end.
        if (needsTrustProblem(routed.problems ?? [])) {
          awaiting.current = [{ ...resolved, needsTrust: true }, ...awaiting.current];
          publish();
          return;
        }
        setNotice(routed.error);
        return;
      }
      // The chat-space runtime keeps the run; its chat cannot be opened from the runtime in front.
      if (routed.kind === "chatSpace") {
        setNotice(chatSpaceNotice(routed, agent.title));
        return;
      }
      const current = latest.current;
      const listing = { projectId, agents: [agent] };
      const failure = await openRunChat(
        current,
        routed.sessionId,
        runProjectIdOf(agent, listing, current.projects)
      );
      if (failure !== null) setNotice(failure);
    },
    [api, publish]
  );

  const handle = useCallback(
    async (url: string): Promise<void> => {
      const link = parseAgentRunLink(url);
      if (!link) return;
      const found = await resolveLink(api, latest.current, link);
      if ("notice" in found) {
        setNotice(found.notice);
        return;
      }
      // A link with text always asks: the text is what the user is agreeing to send.
      const resolved = { ...found, key: consentKey(found.agent, found.scope) };
      if (!found.needsTrust && !link.text && isLinkAllowed(storage, resolved.key)) {
        await start(resolved);
        return;
      }
      awaiting.current = [...awaiting.current, resolved];
      publish();
    },
    [api, start, storage, publish]
  );

  const drain = useCallback(() => {
    for (const url of queue.current.splice(0)) void handle(url);
  }, [handle]);

  useLinkSubscription(bridge, latest, queue, drain);

  // Links that arrived while the runtime was still connecting.
  useEffect(() => {
    if (ready) drain();
  }, [ready, drain]);

  const reviewResolved = useReviewInProject(latest, setNotice);

  const confirm = useCallback(() => {
    const resolved = awaiting.current.shift();
    publish();
    if (!resolved) return;
    if (resolved.needsTrust) {
      reviewResolved(resolved);
      return;
    }
    if (!resolved.link.text) allowLink(storage, resolved.key);
    void start(resolved);
  }, [start, storage, reviewResolved, publish]);

  const cancel = useCallback(() => {
    awaiting.current.shift();
    publish();
  }, [publish]);

  return {
    pending,
    notice,
    confirm,
    cancel,
    dismissNotice: () => setNotice(null),
    showNotice: setNotice
  };
}
