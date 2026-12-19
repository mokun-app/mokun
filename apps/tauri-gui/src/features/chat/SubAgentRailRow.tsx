/**
 * A rail `agent` row: the sub-agent's accordion row (running card, finished
 * compact row) drawn where its spawn step sits in the turn. The run record
 * rides a transcript message, not the step, so the transcript hands the
 * records down through `SubAgentRailProvider`; the rail never reads messages.
 * A record arrives a moment after the spawn step — until then the row is a
 * placeholder with the fallback cup in the step's phase.
 */

import type { JSX, ReactNode } from "react";
import { createContext, useContext, useMemo } from "react";
import type { ChatStepView } from "../../domain/presentation.js";
import { readRunStarts, resolveRailRun } from "../../domain/sub-agent-runs.js";
import {
  findSubAgent,
  SUB_AGENT_OUTCOME_LABEL,
  type SubAgentBlock,
  type SubAgentView
} from "../../domain/sub-agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { fontStacks, paletteFor, proseMatchedSize, type ThemeMode } from "../../ui/theme/tokens.js";
import type { ChatMessage } from "../../domain/presentation.js";
import { SubAgentAccordionRow } from "./SubAgentAccordionRow.js";
import { SubAgentIcon } from "./SubAgentIcon.js";

interface SubAgentRailSource {
  starts: readonly ChatMessage[];
  roster: readonly SubAgentView[];
}

const EMPTY_SOURCE: SubAgentRailSource = { starts: [], roster: [] };
const SubAgentRailContext = createContext<SubAgentRailSource>(EMPTY_SOURCE);

export function SubAgentRailProvider({
  messages,
  roster,
  children
}: {
  messages: unknown;
  roster: readonly SubAgentView[];
  children: ReactNode;
}): JSX.Element {
  const starts = useMemo(() => readRunStarts(messages), [messages]);
  const value = useMemo(() => ({ starts, roster }), [starts, roster]);
  return <SubAgentRailContext.Provider value={value}>{children}</SubAgentRailContext.Provider>;
}

/** What an agent chip is called: the run's name, else the roster's, else the spawn step's own words. */
export function useAgentChipTitle(
  agentId: string | undefined,
  steps: readonly ChatStepView[]
): string {
  const { starts, roster } = useContext(SubAgentRailContext);
  const callIds = steps.flatMap((step) => (step.toolCallId ? [step.toolCallId] : []));
  const record = resolveRailRun(starts, callIds, agentId)?.subAgentRun;
  const first = steps[0];
  return (
    record?.name ??
    roster.find((entry) => entry.id === agentId)?.name ??
    (first?.subtitle?.trim() || first?.title || uiText("subAgents.starting"))
  );
}

export function SubAgentRailRow({
  mode,
  chatFontSize,
  agentId,
  steps,
  phase
}: {
  mode: ThemeMode;
  chatFontSize: number;
  agentId: string | undefined;
  steps: readonly ChatStepView[];
  phase: ChatStepView["phase"];
}): JSX.Element {
  const { starts, roster } = useContext(SubAgentRailContext);
  const callIds = steps.flatMap((step) => (step.toolCallId ? [step.toolCallId] : []));
  const start = resolveRailRun(starts, callIds, agentId);
  const record = start?.subAgentRun;
  if (!start || !record) {
    return (
      <PendingAgentRow
        mode={mode}
        chatFontSize={chatFontSize}
        phase={phase}
        agent={roster.find((entry) => entry.id === agentId)}
      />
    );
  }
  const block: SubAgentBlock = {
    kind: "subAgent",
    key: `sa_${start.id}`,
    name: record.name,
    start,
    content: [],
    end: null
  };
  const agent =
    roster.find((entry) => entry.id === record.agentId) ?? findSubAgent(record.name, [...roster]);
  const live = record.status === "running" ? agent?.currentAction : undefined;
  return (
    <li data-kind="agent" style={{ minWidth: 0 }}>
      <SubAgentAccordionRow
        mode={mode}
        block={block}
        chatFontSize={chatFontSize}
        inRail
        {...(live !== undefined ? { liveAction: live } : {})}
        {...(agent ? { agentType: agent.type, roster: agent } : {})}
      />
    </li>
  );
}

function pendingLabel(phase: ChatStepView["phase"], agent: SubAgentView | undefined): string {
  if (phase === "failed") return SUB_AGENT_OUTCOME_LABEL.failed;
  if (phase === "cancelled") return SUB_AGENT_OUTCOME_LABEL.interrupted;
  if (phase === "completed") return SUB_AGENT_OUTCOME_LABEL.completed;
  return agent?.name ?? uiText("subAgents.starting");
}

function PendingAgentRow({
  mode,
  chatFontSize,
  phase,
  agent
}: {
  mode: ThemeMode;
  chatFontSize: number;
  phase: ChatStepView["phase"];
  agent: SubAgentView | undefined;
}): JSX.Element {
  const running = phase === "running" || phase === "pending";
  return (
    <li
      data-kind="agent"
      data-phase={phase}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        minHeight: 28,
        padding: "4px 8px",
        fontFamily: fontStacks.chrome,
        fontSize: proseMatchedSize(chatFontSize),
        color: paletteFor(mode).inkMuted
      }}
    >
      <SubAgentIcon icon={agent?.icon} size={18} muted={!running} />
      <span className={running ? "cx-pulse" : undefined}>{pendingLabel(phase, agent)}</span>
    </li>
  );
}
