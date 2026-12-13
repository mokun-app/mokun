/**
 * Which screen the Agents page shows (the overview or one agent's editor) and
 * what opens an editor: the "New agent" and row clicks, a request from outside
 * (a chat's pre-filled agent, a run chat's link, an outside link's "Review and
 * trust"), and the trust card right after a save that left powers untrusted.
 * A request that would replace an editor with unsaved edits waits for a yes.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { LeaveGuard } from "../../application/leave-guard.js";
import type { AgentsRequest } from "../../application/chat-destination.js";
import type { AgentsCommands } from "../../app/use-agents-commands.js";
import { blankAgentDraft, draftFromAgent, type AgentPrefill } from "../../domain/agent-editor.js";
import { agentKey, type AgentView } from "../../domain/agents.js";
import { screenHandle, type AgentsWorkspace, type Screen } from "./use-agents-workspace.js";

export type { Screen };

export interface AgentsScreen {
  screen: Screen;
  agents: AgentView[];
  /** The open editor's agent as the runtime last reported it; null for an unsaved new one. */
  current: AgentView | null;
  onSavedHandle: (handle: string | null) => void;
  held: AgentsRequest | null;
  startNew: (prefill?: AgentPrefill) => void;
  open: (agent: AgentView, options?: { showCheck?: boolean }) => void;
  backToOverview: () => void;
  onDirtyChange: (dirty: boolean) => void;
  keepEditing: () => void;
  discardAndApply: () => void;
}

const newScreen = (prefill: AgentPrefill): Screen => ({
  kind: "edit",
  key: Date.now(),
  draft: blankAgentDraft("project", prefill),
  original: null,
  ...(prefill.sheet ? { sheet: prefill.sheet } : {}),
  ...(prefill.sheetIndex !== undefined ? { sheetIndex: prefill.sheetIndex } : {}),
  ...(prefill.focus === "prompt" ? { focusPrompt: true } : {}),
  ...(prefill.focus === "handle" ? { focusHandle: true } : {})
});

const editScreen = (agent: AgentView, showCheck = false): Screen => ({
  kind: "edit",
  key: Date.now(),
  draft: draftFromAgent(agent, agent.source === "user" ? "user" : "project"),
  original: agent,
  ...(showCheck ? { showCheck: true } : {})
});

/**
 * The agent an open editor is about, from the listing: a save, a trust, a pause or a run changes
 * what the runtime reports, and the editor follows. The editor's own snapshot stands in while the
 * listing does not have the agent (yet).
 */
export function liveAgent(
  agents: readonly AgentView[],
  original: AgentView | null,
  savedHandle: string | null
): AgentView | null {
  const name = original?.name ?? savedHandle;
  if (name === null) return original;
  // The same handle may exist in two homes: the editor's own agent wins.
  const named = agents.filter((entry) => entry.name === name);
  return (
    named.find((entry) => original && agentKey(entry) === agentKey(original)) ??
    named[0] ??
    original
  );
}

export function useAgentsScreen(
  commands: AgentsCommands,
  request: AgentsRequest | undefined,
  workspace: AgentsWorkspace,
  leaveGuard?: LeaveGuard,
  /** The project a new automation starts in when nothing names one (the list's filter); null = none. */
  defaultHome: string | null = null
): AgentsScreen {
  const { screen } = workspace;
  const agents = commands.listing?.agents ?? [];
  const dirty = useRef(false);
  const { setDirty } = workspace;
  const onDirtyChange = useCallback(
    (value: boolean) => {
      dirty.current = value;
      setDirty(value);
    },
    [setDirty]
  );
  const [held, setHeld] = useState<AgentsRequest | null>(null);
  const [savedHandle, setSavedHandle] = useState<string | null>(null);
  // Every screen starts clean: an editor opened over another one would otherwise inherit its flag.
  const show = (next: Screen): void => {
    dirty.current = false;
    setSavedHandle(null);
    workspace.show(next);
  };
  // The open editor is this agent's: opened on it, or it saved the draft under that handle.
  const editsAgent = (name: string): boolean =>
    screen.kind === "edit" && (screenHandle(screen) === name || savedHandle === name);
  const editing = screen.kind === "edit";
  useEffect(() => leaveGuard?.register(() => editing && dirty.current), [leaveGuard, editing]);

  const apply = (next: AgentsRequest): void => {
    if (next.kind === "new") show(newScreen(next.prefill));
    else {
      const agent = agents.find((entry) => entry.name === next.name);
      if (agent) show(editScreen(agent, next.showCheck === true));
    }
  };

  // Each request opens once; an edit of an agent the catalog has not listed yet waits for it.
  const handledRequest = useRef(0);
  useEffect(() => {
    if (!request || handledRequest.current === request.key) return;
    const known = request.kind === "new" || agents.some((entry) => entry.name === request.name);
    if (!known) {
      if (commands.listing !== null) handledRequest.current = request.key;
      return;
    }
    handledRequest.current = request.key;
    // The editor already open for this agent (kept while its run chat was shown) is the answer.
    if (request.kind === "edit" && editsAgent(request.name)) return;
    if (screen.kind === "edit" && dirty.current) setHeld(request);
    else apply(request);
  }, [request, commands.listing]);

  // A save that left powers untrusted opens its editor on the trust card (once the list has it).
  const { trustReview, clearTrustReview } = commands;
  useEffect(() => {
    if (trustReview === null) return;
    const agent = agents.find((entry) => entry.name === trustReview);
    if (!agent) return;
    clearTrustReview();
    // The editor that saved it already follows the listing and shows the trust card.
    if (editsAgent(agent.name)) return;
    if (screen.kind === "edit" && dirty.current) {
      setHeld({ kind: "edit", name: agent.name, key: Date.now() });
      return;
    }
    show(editScreen(agent));
  }, [trustReview, commands.listing]);

  return {
    screen,
    agents,
    current: screen.kind === "edit" ? liveAgent(agents, screen.original, savedHandle) : null,
    onSavedHandle: setSavedHandle,
    held,
    startNew: (prefill = {}) => show(newScreen({ homeProjectId: defaultHome, ...prefill })),
    open: (agent, options) => show(editScreen(agent, options?.showCheck === true)),
    backToOverview: () => show({ kind: "overview" }),
    onDirtyChange,
    keepEditing: () => setHeld(null),
    discardAndApply: () => {
      const next = held;
      setHeld(null);
      if (next) apply(next);
    }
  };
}
