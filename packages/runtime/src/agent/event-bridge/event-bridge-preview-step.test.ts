import { reconstructToolStep } from "../presentation/turn-presentation-reconstruct.js";
import { describe, expect, it } from "vitest";

import { AgentEventBridge } from "./agent-event-bridge.js";
import { AgentStore } from "../store/agent-store.js";
import { AgentEventEmitter, type AnyAgentEvent } from "../events.js";
import { ToolRegistry } from "../tool-registry.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import { createDryRunMiddleware, type DryRunSession } from "../agent-runs/dry-run.js";
import { buildExecutionHooks } from "../orchestrator/phases/execute-tools-hooks.js";
import { executeToolCalls } from "../turn/tool-call/tool-executor.js";
import { formatPermissionRejection } from "../../permissions/permission-resolution.js";
import {
  finalizeTurnPresentation,
  buildTurnCollapseSummary
} from "../presentation/build-turn-collapse-summary.js";
import { buildGroupChips } from "../presentation/build-turn-groups.js";
import { buildTurnRuns } from "../presentation/build-turn-runs.js";
import { buildDeliverableFiles } from "../presentation/build-deliverable-files.js";
import { migrateTurnPresentations } from "../presentation/turn-presentation-migrate.js";
import { applySubAgentProgress, createSubAgentRun } from "../presentation/sub-agent-run.js";
import {
  localizeLiveTurnSteps,
  localizeStepMessage,
  renderStepPhrase
} from "../../display-catalog/step-phrases.js";
import { phrase } from "../../display-catalog/render-phrase.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { DisplayLocale } from "../../utils/display-locale.js";
import type { TurnStepSnapshot } from "../../contracts/presentation-types.js";

const LOCALES: readonly DisplayLocale[] = ["en", "de"];

const titleIn = (locale: DisplayLocale, key: string) => renderStepPhrase(locale, { key });
const outcomeIn = (locale: DisplayLocale) => renderStepPhrase(locale, phrase("outcome.not_run"));

function call(id: string, name: string, args: object): ProviderToolCall {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

function dryRun(): DryRunSession {
  return {
    workspaceRoot: "/ws/project",
    grants: [],
    mcpServerIdOf: () => "linear",
    askMcp: async () => "skip",
    onCall: () => {}
  };
}

const PREVIEWED = [
  call("c1", "workspace_create", { path: "report.html", content: "<p>draft</p>" }),
  call("c2", "create_document", { path: "summary.docx", title: "Summary" }),
  call("c3", "mcp_linear_create_issue", { title: "Water the beds" })
];

/** Runs `calls` through the real executor, hooks and event bridge. */
async function run(calls: ProviderToolCall[], middlewares: ToolMiddleware[]) {
  const store = new AgentStore({ messages: [] });
  const events = new AgentEventEmitter();
  const seen: AnyAgentEvent[] = [];
  events.on((event) => seen.push(event));
  const orchestrator = {
    on: (handler: (event: AnyAgentEvent) => void) => events.on(handler),
    getQaGateState: () => undefined,
    getEvidenceLedger: () => undefined,
    getSlicePlanActive: () => false
  };
  new AgentEventBridge(orchestrator as never, store, 0, {}, undefined, undefined, null).attach();
  const registry = new ToolRegistry();
  for (const { function: fn } of calls) {
    registry.register({
      name: fn.name,
      function: { name: fn.name, description: "", parameters: { type: "object" } },
      execute: async () => {
        throw new Error("disk full");
      }
    } as never);
  }
  const host = {
    id: "main",
    eventEmitter: events,
    submitInput: {},
    turnState: { current: "executing" },
    transitionTurn: () => {},
    unresolvedPartialDeliverables: new Map(),
    dialect: { dialectModelId: "" }
  };
  const hooks = buildExecutionHooks(host as never, {
    guardSteerNotes: new Map(),
    guardDisplayNotes: new Map(),
    airlockOutcomes: new Map(),
    airlockInputs: new Map()
  });
  events.emit({ type: "turn_started", orchestratorId: "main" });
  await executeToolCalls(calls, registry, middlewares, hooks, undefined, "enforce");
  const steps = (store.getState().liveTurnPresentation?.steps ?? []).filter(
    (step) => step.kind === "tool"
  );
  const rows = store.getState().messages.filter((message) => message.role === "tool");
  return { store, steps, rows, seen };
}

const preview = () => run(PREVIEWED, [createDryRunMiddleware(dryRun)]);

describe("previewed step", () => {
  it("settles as done under the preview title, in each language", async () => {
    const { steps, rows, seen } = await preview();
    expect(seen.filter((e) => e.type === "tool_result" && e.simulated)).toHaveLength(3);
    expect(steps).toHaveLength(3);
    for (const locale of LOCALES) {
      const live = localizeLiveTurnSteps({ steps } as never, locale) as unknown as {
        steps: TurnStepSnapshot[];
      };
      const stored = rows.map((row) => localizeStepMessage(row as never, locale) as never);
      for (const step of [...live.steps, ...stored.map((r: (typeof rows)[0]) => r.presentation!)]) {
        expect(step).toMatchObject({
          phase: "completed",
          title: titleIn(locale, "previewed"),
          outcome: outcomeIn(locale)
        });
      }
    }
    expect(steps.map((step) => step.subtitle)).toEqual([
      "report.html",
      "summary.docx",
      "Water the beds"
    ]);
  });

  it("falls back to the title or tool name where the arguments name no file", async () => {
    const calls = [
      call("c1", "create_document", { title: "Summary" }),
      call("c2", "mcp_linear_list_teams", {})
    ];
    const { steps } = await run(calls, [createDryRunMiddleware(dryRun)]);
    expect(steps.map((step) => step.subtitle)).toEqual(["Summary", "Linear · List Teams"]);
  });

  it("names no file, diff or failure", async () => {
    const { steps, rows } = await preview();
    for (const row of rows) {
      expect(row.isError).toBe(false);
      expect(row.text).toBe("");
      for (const field of [
        "writtenFiles",
        "targetPath",
        "targetPaths",
        "diff",
        "fileChanges",
        "detail"
      ]) {
        expect(row.presentation).not.toHaveProperty(field);
      }
    }
    for (const step of steps) {
      for (const field of ["targetPath", "diff", "fileChanges", "additions", "browser"]) {
        expect(step).not.toHaveProperty(field);
      }
    }
    expect(buildDeliverableFiles(rows)).toBeUndefined();
    const restored = migrateTurnPresentations(rows).messages;
    expect(restored.map((row) => row.presentation)).toEqual(rows.map((row) => row.presentation));
  });

  it("counts as no edit, file or check in the turn's summaries", async () => {
    const { steps } = await preview();
    const finished = finalizeTurnPresentation({ turnId: "t", startedAt: 0, steps });
    expect(finished.filesChanged).toBeUndefined();
    expect(finished.steps.some((step) => step.countsInDiff)).toBe(false);
    const title = titleIn("en", "previewed")!;
    expect(finished.collapseSummary).toBe(
      renderStepPhrase("en", phrase("collapse.title_repeated", { title, count: 3 }))
    );
    const many = [...steps, ...steps.map((step) => ({ ...step, id: `${step.id}-again` }))];
    expect(buildTurnCollapseSummary(many)).not.toContain("Edited");
    const chips = buildGroupChips(many).map((chip) => chip.phrase.key);
    expect(chips).toContain("explore.steps");
    expect(chips).not.toContain("explore.edited");
    expect(chips).not.toContain("explore.server");
    const page = { ...steps[0]!, targetPath: "report.html" };
    const check = { ...page, id: "v", icon: "browser" as const };
    expect(buildTurnRuns([page, { ...page, id: "b" }, check]).runs).toEqual([]);
  });

  it("shows a sub-agent's previewed call under the same title", () => {
    const run = createSubAgentRun({
      agentId: "a",
      name: "Ada",
      agentType: "general",
      title: "t",
      brief: "b",
      now: 0
    });
    const progress = {
      toolCallId: "c1",
      toolName: "workspace_create",
      argumentsJson: '{"path":"report.html"}'
    };
    const started = applySubAgentProgress(run, { kind: "tool_started", ...progress }, 1);
    const done = applySubAgentProgress(
      started,
      { kind: "tool_finished", ...progress, failed: false, previewed: true },
      2
    );
    expect(done.steps[0]).toMatchObject({
      phase: "completed",
      title: titleIn("en", "previewed"),
      subtitle: "report.html"
    });
  });
});

describe("a call that did not preview", () => {
  const create = PREVIEWED.slice(0, 1);

  it("keeps a real failure", async () => {
    const { steps, rows } = await run(create, []);
    expect(steps[0]).toMatchObject({ phase: "failed", title: titleIn("en", "create") });
    expect(rows[0]!.isError).toBe(true);
  });

  it("says that the user refused, which is no failure", async () => {
    const refuse: ToolMiddleware = () => async () => formatPermissionRejection("user_denied");
    const { steps, rows } = await run(create, [refuse]);
    expect(steps[0]).toMatchObject({ phase: "cancelled", title: titleIn("en", "step_declined") });
    expect(reconstructToolStep(rows[0]!)).toMatchObject({ phase: "cancelled" });
    const chips = buildGroupChips(steps).map(({ text, failed }) => [text, failed]);
    expect(chips).toContainEqual(["1 denied", undefined]);
    expect(rows[0]!.isError).toBe(true);
  });

  it("keeps a cancelled step", async () => {
    const cancel: ToolMiddleware = () => async () => '{"success":false,"cancelled":true}';
    const { steps } = await run(create, [cancel]);
    expect(steps[0]).toMatchObject({
      phase: "cancelled",
      title: titleIn("en", "cancelled_create")
    });
    expect(steps[0]!.outcome).toBeUndefined();
  });
});
