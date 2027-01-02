/** What the run produces: diff, subagents, shell tasks, context. */

import {
  collectSubAgentRuns,
  type SubAgentRun
} from "../../../tauri-gui/src/domain/sub-agent-runs.js";
import {
  readActiveSubAgents,
  SUB_AGENT_OUTCOME_LABEL
} from "../../../tauri-gui/src/domain/sub-agents.js";
import {
  usageHonestyRows,
  type UsageCostDisplay
} from "../../../tauri-gui/src/domain/usage-honesty.js";

import { isRunning } from "../../../tauri-gui/src/features/chat/rail-beats.js";

import type { App, Command } from "../app.js";
import { original } from "../runtime/sanitize.js";
import { contextReport } from "../ui/context.js";
import { diffLines } from "../ui/diff.js";
import { compactNumber, wrap } from "../ui/lines.js";
import { paint } from "../ui/theme.js";
import { openAgentChat } from "./agent-chat.js";
import { isRecord, records, str } from "./values.js";

async function diff(app: App): Promise<void> {
  // A chat in a worktree has its own files.
  const chat = app.view().focusedSessionId;
  const ofChat = chat ? { sessionId: chat } : {};
  const files = records(await app.call("loadWorkspaceGitChanges", ofChat), "files");
  app.list({
    title: "Changes",
    empty: "No uncommitted changes",
    items: files.map((file) => ({
      label: str(file.path),
      hint: `${str(file.status)} +${Number(file.insertions ?? 0)} −${Number(file.deletions ?? 0)}`,
      run: () => {
        app.read(str(file.path), (width) => diffLines(str(file.patch), width));
      }
    })),
    keys: [
      {
        key: "ctrl+d",
        label: "discard",
        run: (_item, index) => {
          const file = original(files[index]);
          app.closeAll();
          if (!file) return;
          const lost = file.isUntracked
            ? `${str(file.path)} is a new file and is deleted.`
            : `${str(file.path)} loses its uncommitted changes.`;
          app.confirm("Discard changes", [lost], () =>
            app.attempt(
              () =>
                app.call("discardWorkspaceGitFile", {
                  path: file.path,
                  isUntracked: file.isUntracked,
                  ...ofChat
                }),
              "Discarded"
            )
          );
        }
      }
    ]
  });
}

export function runs(app: App) {
  const { messages, scalars } = app.view().stream;
  return collectSubAgentRuns(messages, readActiveSubAgents(scalars.activeSubAgents), Date.now());
}

export const openSubAgent = (app: App, agentId: string): void =>
  openAgentChat(
    app,
    agentId,
    () => runs(app).find((run) => run.agentId === agentId),
    (run) => stopSubAgent(app, run)
  );

/** Ends one agent; the answer that started it goes on. */
function stopSubAgent(app: App, run: SubAgentRun): void {
  if (run.model.status !== "running") return app.say(`${run.name} is not running`);
  const chat = { id: app.view().focusedSessionId ?? "", agentId: run.agentId };
  app.attempt(async () => {
    const answer = await app.call("stopSubAgent", chat);
    if (!isRecord(answer) || answer.success !== true) throw new Error(`${run.name} had ended`);
  }, `Stopped ${run.name}`);
}

/** The call that starts one is still being written. */
const startsAgent = (app: App): boolean =>
  (app.view().stream.liveTurn?.steps ?? []).some(
    (step) => isRunning(step.phase) && step.toolName === "spawn_subagent"
  );

function subagents(app: App): void {
  const live = () =>
    runs(app).map((run) => ({
      label: run.name,
      hint: SUB_AGENT_OUTCOME_LABEL[run.model.status],
      detail: run.model.title,
      run: () => openSubAgent(app, run.agentId)
    }));
  app.list({
    title: "Sub-agents",
    empty: startsAgent(app) ? "A sub-agent is starting" : "No sub-agents in this chat",
    items: live(),
    live,
    keys: [
      {
        key: "ctrl+d",
        label: "stop",
        run: (_item, index) => {
          const run = runs(app)[index];
          if (run) stopSubAgent(app, run);
        }
      }
    ]
  });
}

async function output(app: App, taskId: string, command: string): Promise<void> {
  const read = (await app.call("readInspectorShellTask", { taskId, offset: 0 })) as {
    output?: string;
    status?: string;
  };
  app.read(command, (width) => wrap(str(read.output, "(no output)"), width));
}

/** The commands the running answer waits for; the runtime lists only those beside the chat. */
function awaitedCommands(app: App): Record<string, unknown>[] {
  return (app.view().stream.liveTurn?.steps ?? []).flatMap((step) =>
    isRunning(step.phase) && step.shellTaskId
      ? [{ taskId: step.shellTaskId, command: step.command, status: "the answer waits for it" }]
      : []
  );
}

const taskState = (task: Record<string, unknown>): string =>
  [task.stoppedByUser === true ? "stopped by you" : str(task.status), str(task.origin)]
    .filter(Boolean)
    .join(" · ");

async function tasks(app: App): Promise<void> {
  const beside = records(await app.call("listInspectorShellTasks", {}), "tasks");
  const listed = new Set(beside.map((task) => task.taskId));
  const all = [...awaitedCommands(app).filter((task) => !listed.has(task.taskId)), ...beside];
  app.list({
    title: "Shell tasks",
    empty: "No shell tasks",
    items: all.map((task) => ({
      label: str(task.command),
      hint: taskState(task),
      run: () => app.attempt(() => output(app, str(task.taskId), str(task.command)))
    })),
    keys: [
      {
        key: "ctrl+d",
        label: "stop",
        run: (_item, index) => {
          const task = all[index];
          app.closeAll();
          if (task) {
            app.attempt(
              () => app.call("killInspectorShellTask", { taskId: task.taskId }),
              "Stopped"
            );
          }
        }
      }
    ]
  });
}

function context(app: App): void {
  app.read("Context", (width) => contextReport(app.view().stream.scalars, width));
}

/** A price, a provider that charges nothing per message, and an unknown price read differently. */
function costWords(totals: Record<string, unknown>, cost: UsageCostDisplay | null): string {
  if (!cost) return paint.muted("not known: no price for this model");
  const free = Number(totals.costUsd) === 0 && totals.costEstimated !== true;
  const source = free ? "reported by the provider, as on a flat plan" : cost.label;
  return `${cost.value}${paint.muted(`  ${source}`)}`;
}

function usage(app: App): void {
  app.read("Usage", () => {
    const { usageLedger } = app.view().stream.scalars;
    const ledger = isRecord(usageLedger) ? usageLedger : {};
    const rows = usageHonestyRows(null, usageLedger);
    const last = isRecord(ledger.thisSubmit) ? ledger.thisSubmit : {};
    const chat = isRecord(ledger.session) ? ledger.session : {};
    const part = (
      title: string,
      totals: Record<string, unknown>,
      cost: UsageCostDisplay | null
    ) => {
      const lines = TOKEN_ROWS.filter(([key]) => Number(totals[key]) > 0).map(
        ([key, label]) => `${label.padEnd(18)}${compactNumber(Number(totals[key]))}`
      );
      if (lines.length) lines.push(`${"Cost".padEnd(18)}${costWords(totals, cost)}`);
      return lines.length ? [paint.bold(title), ...lines, ""] : [];
    };
    const shown = [
      ...part("Last message", last, rows.submitCost),
      ...(rows.sessionIncomplete
        ? [paint.bold("This chat"), rows.sessionIncomplete]
        : part("This chat", chat, rows.sessionCost))
    ];
    return shown.length ? shown : ["Nothing was used in this chat yet"];
  });
}

const TOKEN_ROWS: ReadonlyArray<readonly [string, string]> = [
  ["promptTokens", "Input"],
  ["cachedTokens", "  from cache"],
  ["completionTokens", "Output"],
  ["reasoningTokens", "  thinking"]
];

export const workCommands: Command[] = [
  { name: "diff", description: "Uncommitted changes", run: diff },
  { name: "subagents", description: "What the sub-agents do", run: subagents },
  { name: "tasks", description: "Shell tasks", run: tasks },
  { name: "context", description: "What fills the context", run: context },
  { name: "usage", alias: "cost", description: "Tokens and cost of this chat", run: usage }
];
