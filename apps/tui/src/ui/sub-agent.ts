/** Subagents as the chat, the sidebar and `/subagents` show them. */

import {
  subAgentElapsedLabel,
  subAgentStepCountLabel,
  subAgentTokensLabel,
  SUB_AGENT_OUTCOME_LABEL,
  type SubAgentRowModel
} from "../../../tauri-gui/src/domain/sub-agents.js";
import type { SubAgentRun } from "../../../tauri-gui/src/domain/sub-agent-runs.js";
import { uiText } from "../../../tauri-gui/src/i18n/ui-text.js";

import { fit, spread, spreadKeepingRight, wrap } from "./lines.js";
import { spinner } from "./spinner.js";
import { flatRows, Prose } from "./prose.js";
import type { Row } from "./rows.js";
import { paint } from "./theme.js";

export type OpenAgent = (agentId: string) => void;

function mark(status: SubAgentRowModel["status"], now: number): string {
  if (status === "running") return spinner(now);
  if (status === "completed") return paint.success("✓");
  return status === "failed" ? paint.danger("✗") : paint.warning("■");
}

const took = ({ startedAt, endedAt }: SubAgentRowModel, now: number): string =>
  subAgentElapsedLabel(startedAt, endedAt ?? now);

/** What an agent does right now, with the file or query of its newest step. */
function activity({ activityLine, rail }: SubAgentRowModel): string {
  const last = rail.at(-1);
  const target = last?.label === activityLine ? last?.subtitle : undefined;
  return [activityLine, target].filter(Boolean).join(" ");
}

/** Names an agent's rows in the chat. */
export const agentKey = (agentId: string): string => `agent:${agentId}`;

/** One agent in the chat: who does what, and under it what happens now. */
export function agentRows(run: SubAgentRun, width: number, now: number, open: OpenAgent): Row[] {
  const { model, name } = run;
  const running = model.status === "running";
  const steps = model.rail.length + model.omittedSteps;
  const facts = [
    running || model.status === "completed" ? "" : SUB_AGENT_OUTCOME_LABEL[model.status],
    !running && steps ? subAgentStepCountLabel(steps) : "",
    took(model, now)
  ];
  const right = paint.muted(facts.filter(Boolean).join(" · "));
  const task = model.title === name ? "" : `  ${paint.muted(model.title)}`;
  const hit = { key: agentKey(run.agentId), click: () => open(run.agentId) };
  const head = {
    text: spreadKeepingRight(`${mark(model.status, now)} ${name}${task}`, right, width),
    hit
  };
  const doing = running ? activity(model) : "";
  return doing ? [head, { text: paint.muted(fit(`  ${doing}`, width)), hit }] : [head];
}

/** The agents at work, for the narrow sidebar; nothing once all of them are done. */
export function workingAgents(
  runs: readonly SubAgentRun[],
  width: number,
  now: number,
  open: OpenAgent
): Row[] {
  const working = runs.filter(({ model }) => model.status === "running");
  if (!working.length) return [];
  const heading = { text: spread(paint.muted("Sub-agents"), paint.muted("/subagents"), width) };
  return [
    heading,
    ...working.flatMap((run) => {
      const hit = { key: `side-${agentKey(run.agentId)}`, click: () => open(run.agentId) };
      const name = `${spinner(now)} ${run.name}`;
      return [
        { text: spreadKeepingRight(name, paint.muted(took(run.model, now)), width), hit },
        { text: paint.muted(fit(`  ${activity(run.model)}`, width)), hit }
      ];
    })
  ];
}

function stepRows({ rail, omittedSteps }: SubAgentRowModel, width: number, now: number): string[] {
  const rows = rail.map((step) => {
    const state = step.phase === "completed" ? "completed" : step.phase;
    return fit(`${mark(state, now)} ${step.label} ${paint.muted(step.subtitle ?? "")}`, width);
  });
  return omittedSteps ? [paint.muted(`… ${omittedSteps} earlier`), ...rows] : rows;
}

/** How it stands with an agent, in one line. */
export const agentFacts = ({ model }: SubAgentRun, now: number): string =>
  [
    SUB_AGENT_OUTCOME_LABEL[model.status],
    model.definition ?? model.agentType ?? "",
    took(model, now),
    subAgentTokensLabel(model.tokens) ?? ""
  ]
    .filter(Boolean)
    .join(" · ");

/** What one agent was asked, did and reported, as far as its run record says. */
export function agentReport({ model }: SubAgentRun, width: number, prose: Prose): string[] {
  const now = Date.now();
  const part = (title: string, rows: readonly string[]) =>
    rows.length ? [paint.bold(title), ...rows, ""] : [];
  const pending = model.pendingLabel ? [paint.muted(fit(`  ${model.pendingLabel}`, width))] : [];
  return [
    ...part(uiText("subAgents.task"), wrap(model.brief, width)),
    ...part("Steps", [...stepRows(model, width, now), ...pending]),
    ...part(
      uiText("subAgents.report"),
      model.report ? flatRows(prose.rows("report", model.report, width)) : []
    )
  ];
}
