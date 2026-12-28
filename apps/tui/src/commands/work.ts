/** What the run produces: diff, subagents, shell tasks, context. */

import { collectSubAgentRuns } from "../../../tauri-gui/src/domain/sub-agent-runs.js";
import { readActiveSubAgents } from "../../../tauri-gui/src/domain/sub-agents.js";
import {
  usageHonestyRows,
  type UsageCostDisplay
} from "../../../tauri-gui/src/domain/usage-honesty.js";
import { readContextBreakdown } from "../../../tauri-gui/src/domain/context-breakdown.js";

import type { App, Command } from "../app.js";
import { original } from "../runtime/sanitize.js";
import { diffLines } from "../ui/diff.js";
import { compactNumber, elapsed, wrap } from "../ui/lines.js";
import { paint } from "../ui/theme.js";
import { isRecord, records, str } from "./values.js";

async function diff(app: App): Promise<void> {
  const files = records(await app.call("loadWorkspaceGitChanges"), "files");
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
          app.confirm("Discard changes", [`${str(file.path)} loses its uncommitted changes.`], () =>
            app.attempt(
              () =>
                app.call("discardWorkspaceGitFile", {
                  path: file.path,
                  isUntracked: file.isUntracked
                }),
              "Discarded"
            )
          );
        }
      }
    ]
  });
}

function runs(app: App) {
  const { messages, scalars } = app.view().stream;
  return collectSubAgentRuns(messages, readActiveSubAgents(scalars.activeSubAgents), Date.now());
}

/** One subagent: task, steps, report. Re-read on every frame, so a running one stays live. */
function detail(app: App, agentId: string): void {
  app.read(runs(app).find((run) => run.agentId === agentId)?.name ?? "Subagent", (width) => {
    const run = runs(app).find((entry) => entry.agentId === agentId);
    if (!run) return ["This subagent is gone"];
    const { model } = run;
    const took = elapsed((model.endedAt ?? Date.now()) - model.startedAt);
    const facts = [model.status, model.agentType ?? "", took];
    if (model.tokens) facts.push(`${compactNumber(model.tokens)} tokens`);
    const rows = [paint.muted(facts.filter(Boolean).join(" · ")), ""];
    rows.push(paint.bold("Task"), ...wrap(model.brief, width), "", paint.bold("Steps"));
    if (model.omittedSteps) rows.push(paint.muted(`… ${model.omittedSteps} earlier`));
    for (const step of model.rail) {
      const mark =
        step.phase === "running"
          ? paint.warning("●")
          : step.phase === "failed"
            ? paint.danger("✗")
            : paint.success("✓");
      rows.push(...wrap(step.label, width - 2).map((line) => `${mark} ${line}`));
    }
    if (model.activityLine && model.activityLine !== model.rail.at(-1)?.label)
      rows.push(paint.muted(model.activityLine));
    if (model.report) rows.push("", paint.bold("Report"), ...wrap(model.report, width));
    return rows;
  });
}

function subagents(app: App): void {
  app.list({
    title: "Subagents",
    empty: "No subagents in this chat",
    items: runs(app).map((run) => ({
      label: run.name,
      hint: run.model.status,
      detail: run.model.title,
      run: () => detail(app, run.agentId)
    }))
  });
}

async function output(app: App, taskId: string, command: string): Promise<void> {
  const read = (await app.call("readInspectorShellTask", { taskId, offset: 0 })) as {
    output?: string;
    status?: string;
  };
  app.read(command, (width) => wrap(str(read.output, "(no output)"), width));
}

async function tasks(app: App): Promise<void> {
  const all = records(await app.call("listInspectorShellTasks", {}), "tasks");
  app.list({
    title: "Shell tasks",
    empty: "No shell tasks",
    items: all.map((task) => ({
      label: str(task.command),
      hint: `${str(task.status)} · ${str(task.origin)}`,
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
  app.read("Context", () => {
    const { scalars } = app.view().stream;
    const breakdown = readContextBreakdown(scalars.contextBreakdown);
    const rows = [
      `${compactNumber(Number(scalars.contextTokens ?? 0))} of ${compactNumber(Number(scalars.maxContextTokens ?? 0))} tokens`,
      ""
    ];
    for (const part of breakdown?.parts ?? []) {
      rows.push(`${paint.bold(part.kind.padEnd(16))}${compactNumber(part.tokens)}`);
      for (const item of part.items.slice(0, 8)) {
        rows.push(paint.muted(`  ${item.key.padEnd(28)}${compactNumber(item.tokens)}`));
      }
    }
    if (!breakdown) rows.push(paint.muted("The split appears after the first request."));
    return rows;
  });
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
      if (cost) lines.push(`${"Cost".padEnd(18)}${cost.value}${paint.muted(`  ${cost.label}`)}`);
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
  { name: "subagents", description: "What the subagents do", run: subagents },
  { name: "tasks", description: "Shell tasks", run: tasks },
  { name: "context", description: "What fills the context", run: context },
  { name: "usage", alias: "cost", description: "Tokens and cost of this chat", run: usage }
];
