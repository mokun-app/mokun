/**
 * Where a run starts. The chat-space runtime owns chat-project and app-wide agents; while a code
 * project is in front, that runtime is the background one (`background_chat_action`), never the
 * code workspace. A start goes there when the agent is known to belong to the chat space, and
 * also when the runtime in front refuses with `wrong_runtime`. The shell reaches only runtimes it
 * keeps: when none runs, the person is told instead of the run starting in the wrong place.
 */

import {
  createAgentsApi,
  type AgentRunRequest,
  type AgentsApi
} from "../application/agents-api.js";
import type { AgentDiagnostic, AgentView } from "../domain/agents.js";
import { uiText } from "../i18n/ui-text.js";
import {
  backgroundChatExecute,
  backgroundChatStatus
} from "../infrastructure/tauri/desktop-bridge.js";

export type RoutedStart =
  /** Started by the runtime in front: its chat can be opened here. */
  | { kind: "here"; sessionId: string }
  /** Started by the background chat-space runtime: its chat cannot be opened from this runtime. */
  | { kind: "chatSpace"; sessionId: string }
  | { kind: "failed"; error: string; problems?: AgentDiagnostic[] };

export interface StartRouting {
  /** A code runtime is in front (the Code tab). */
  codeInFront: boolean;
  /** The agent is a chat project's or an app-wide one. */
  chatSpaceAgent: boolean;
}

export interface StartPorts {
  foreground: AgentsApi;
  background: AgentsApi;
  /** Whether a background chat-space runtime runs and answers. */
  chatSpaceReachable: () => Promise<boolean>;
}

/** The runtime in front plus the shell's background chat-space runtime. */
export function startPorts(foreground: AgentsApi): StartPorts {
  return {
    foreground,
    background: createAgentsApi(backgroundChatExecute),
    chatSpaceReachable: () =>
      backgroundChatStatus().then(
        (status) => status !== null,
        () => false
      )
  };
}

/** Chat-project and app-wide agents; a workspace's own agents have neither a project nor the user scope. */
export function belongsToChatSpace(
  agent: Pick<AgentView, "source" | "projectId">,
  listingProjectId: string | null
): boolean {
  return agent.source === "user" || (agent.projectId ?? listingProjectId ?? "") !== "";
}

export function chatSpaceNotice(
  start: Extract<RoutedStart, { kind: "chatSpace" | "failed" }>,
  agentTitle: string
): string {
  return start.kind === "chatSpace"
    ? uiText("agents.chatSpace.started", { agent: agentTitle })
    : start.error;
}

async function startInChatSpace(
  ports: StartPorts,
  request: AgentRunRequest,
  agentTitle: string
): Promise<RoutedStart> {
  if (!(await ports.chatSpaceReachable())) {
    return { kind: "failed", error: uiText("agents.chatSpace.unavailable", { agent: agentTitle }) };
  }
  const started = await ports.background.run(request);
  return started.ok
    ? { kind: "chatSpace", sessionId: started.value }
    : {
        kind: "failed",
        error: started.error,
        ...(started.problems ? { problems: started.problems } : {})
      };
}

export async function startRouted(
  ports: StartPorts,
  request: AgentRunRequest,
  routing: StartRouting,
  agentTitle: string
): Promise<RoutedStart> {
  if (routing.codeInFront && routing.chatSpaceAgent) {
    return startInChatSpace(ports, request, agentTitle);
  }
  const started = await ports.foreground.run(request);
  if (started.ok) return { kind: "here", sessionId: started.value };
  if (started.errorCode === "wrong_runtime") return startInChatSpace(ports, request, agentTitle);
  return {
    kind: "failed",
    error: started.error,
    ...(started.problems ? { problems: started.problems } : {})
  };
}
