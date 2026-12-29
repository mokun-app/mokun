import { afterEach, describe, expect, it } from "vitest";

import { buildToolPresentation } from "../agent/presentation/build-tool-presentation.js";
import { turnCollapseFields } from "../agent/presentation/build-turn-collapse-summary.js";
import { applySubAgentProgress, createSubAgentRun } from "../agent/presentation/sub-agent-run.js";
import { LiveTurnTracker } from "../agent/presentation/live-turn-tracker.js";
import {
  reportToolProgress,
  runWithToolProgress,
  type ToolProgressUpdate
} from "./tool-progress.js";
import { phrase, type StepPhraseTables } from "./render-phrase.js";
import type { TurnStepSnapshot } from "../contracts/presentation-types.js";
import {
  buildAnswerPresentation,
  buildThinkingPresentation
} from "../agent/presentation/build-thinking-presentation.js";
import { DISPLAY_LOCALES } from "../utils/display-locale.js";
import { localizeLiveTurn, localizeWireMessages } from "../agent/presentation/localize-wire.js";
import { TOOL_RAIL_TITLES } from "../agent/presentation/tool-rail-titles.js";
import { renderStepPhrase, STEP_PHRASE_CATALOGS } from "./step-phrases.js";
import { STEP_PROSE_REQUIRED_ARGS } from "./step-prose-en.js";
import { STEP_TITLES_EN } from "./step-titles-en.js";

const title = (toolName: string, args: Record<string, unknown> = {}, phase = "completed") =>
  buildToolPresentation({ toolName, args, phase: phase as "completed" | "running" });

describe("step titles", () => {
  it("keep the base titles byte for byte and carry their key", () => {
    expect(title("workspace_write", {}, "running")).toMatchObject({
      title: "Editing",
      phrases: { title: { key: "editing" } }
    });
    expect(title("workspace_write").title).toBe("Edited");
    expect(title("web_search", { query: "x", type: "images" }).title).toBe("Searched images");
    expect(title("workspace_read", { path: "a.ts", view: "skeleton" }).title).toBe(
      "Read a file’s outline"
    );
    expect(title("create_inline_widget", { kind: "checklist" }).title).toBe("Checklist");
    expect(buildThinkingPresentation({ reasoningPreview: "hm" })).toMatchObject({
      title: "Thinking",
      phrases: { title: { key: "thinking" } }
    });
    expect(buildAnswerPresentation({ text: "Done." }).title).toBe("Answer");
  });

  it("carry no key when the title is data", () => {
    expect(title("create_inline_widget", { title: "Q3 revenue" }).phrases?.title).toBeUndefined();
    expect(title("mcp_linear_create_issue").phrases?.title).toBeUndefined();
  });

  it("map every rail-table entry to a catalog title", () => {
    for (const [tool, entry] of Object.entries(TOOL_RAIL_TITLES)) {
      const keys = typeof entry === "string" ? [entry] : Object.values(entry);
      for (const key of keys)
        expect(Object.hasOwn(STEP_TITLES_EN, key), `${tool} ${key}`).toBe(true);
    }
  });

  it("have every title in every catalog language", () => {
    for (const locale of DISPLAY_LOCALES) {
      for (const key of Object.keys(STEP_TITLES_EN) as (keyof typeof STEP_TITLES_EN)[]) {
        expect(STEP_PHRASE_CATALOGS[locale].titles[key].trim(), `${locale} ${key}`).toBeTruthy();
      }
    }
  });
});

describe("step localizer on the wire", () => {
  const step = (overrides: Record<string, unknown> = {}) => ({
    id: "s1",
    kind: "tool",
    phase: "completed",
    title: "Edited",
    summary: "src/a.ts",
    phrases: { title: { key: "edited" } },
    ...overrides
  });

  it("shows a message's presentation and finished steps in the connection's language", () => {
    const message = {
      id: "m1",
      role: "assistant",
      text: "Done.",
      presentation: {
        kind: "tool",
        title: "Edited",
        summary: "src/a.ts",
        phrases: { title: { key: "edited" } }
      },
      turnPresentation: { turnId: "t1", steps: [step()] }
    };
    const [localized] = localizeWireMessages([message], "de");
    expect(localized).toMatchObject({
      presentation: { title: "Bearbeitet", summary: "src/a.ts" },
      turnPresentation: { steps: [{ title: "Bearbeitet", summary: "src/a.ts" }] }
    });
    expect(message.presentation.title).toBe("Edited");
    expect(localizeWireMessages([message], "en")[0]).toBe(message);
  });

  it("leaves a field a later step rewrote, and data titles, as they are", () => {
    const rewritten = step({ title: "Stopped mid-stream" });
    const data = step({ title: "Q3 revenue", phrases: undefined });
    const live = localizeLiveTurn({ turnId: "t1", steps: [rewritten, data] }, "ja") as {
      steps: unknown[];
    };
    expect(live.steps[0]).toBe(rewritten);
    expect(live.steps[1]).toBe(data);
  });

  it("keeps an unchanged live step the same object across flushes", () => {
    const running = step({
      phase: "running",
      title: "Editing",
      phrases: { title: { key: "editing" } }
    });
    const first = localizeLiveTurn({ turnId: "t1", steps: [running] }, "fr") as {
      steps: unknown[];
    };
    const second = localizeLiveTurn({ turnId: "t1", steps: [running] }, "fr") as {
      steps: unknown[];
    };
    expect(first.steps[0]).toMatchObject({ title: "Modification" });
    expect(second.steps[0]).toBe(first.steps[0]);
  });
});

describe("result body on the wire", () => {
  const german = STEP_PHRASE_CATALOGS.de;
  afterEach(() => {
    (STEP_PHRASE_CATALOGS as { de: StepPhraseTables }).de = german;
  });

  const body = phrase("result.matches", { count: 3 });
  const toolMessage = (overrides: Record<string, unknown> = {}) => ({
    id: "m1",
    role: "tool",
    text: "3 matches",
    presentation: { kind: "tool", title: "Searched", summary: "", phrases: { body } },
    ...overrides
  });

  it("shows the body in the connection's language, once per source message", () => {
    (STEP_PHRASE_CATALOGS as { de: StepPhraseTables }).de = {
      ...german,
      prose: { ...german.prose, "result.matches": (a) => `${a.count} Treffer` }
    };
    const message = toolMessage();
    const [first] = localizeWireMessages([message], "de") as { text: string }[];
    const [second] = localizeWireMessages([message], "de");
    expect(first?.text).toBe("3 Treffer");
    expect(second).toBe(first);
    expect(message.text).toBe("3 matches");
    expect(localizeWireMessages([message], "en")[0]).toBe(message);
  });

  it("keeps a text a later step rewrote or the light wire cut, and a body without a phrase", () => {
    (STEP_PHRASE_CATALOGS as { de: StepPhraseTables }).de = {
      ...german,
      prose: { ...german.prose, "result.matches": (a) => `${a.count} Treffer` }
    };
    const rewritten = toolMessage({ text: "3 matches in a.ts" });
    const cut = toolMessage({ text: "3 mat", textDeferred: true });
    const data = toolMessage({
      presentation: { kind: "tool", title: "Searched", summary: "", phrases: {} }
    });
    for (const message of [rewritten, cut, data]) {
      const [de] = localizeWireMessages([message], "de") as { text: string }[];
      expect(de?.text).toBe(message.text);
    }
  });
});

/** Data for any phrase: every arg a base template names, plus every required arg. */
const SAMPLE_ARGS: Record<string, string | number> = Object.fromEntries(
  [
    ...Object.values(STEP_PHRASE_CATALOGS.en.prose).flatMap((template) =>
      typeof template === "string"
        ? [...template.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!)
        : []
    ),
    ...Object.values(STEP_PROSE_REQUIRED_ARGS).flat()
  ].map((name) => [name, 2])
);

describe("step prose", () => {
  it("renders every phrase in every catalog language", () => {
    for (const locale of DISPLAY_LOCALES) {
      for (const key of Object.keys(STEP_PHRASE_CATALOGS.en.prose)) {
        const text = renderStepPhrase(locale, { key, args: SAMPLE_ARGS });
        expect(text?.trim(), `${locale} ${key}`).toBeTruthy();
        expect(text, `${locale} ${key}`).not.toContain("undefined");
      }
    }
  });

  it("renders nothing for a phrase missing its data", () => {
    expect(renderStepPhrase("de", { key: "label.reading_path" })).toBeUndefined();
    expect(renderStepPhrase("de", { key: "summary.items" })).toBeUndefined();
    expect(renderStepPhrase("de", { key: "no.such_key" })).toBeUndefined();
  });

  it("shows summaries, subtitles and label headings in the connection's language", () => {
    const running = buildToolPresentation({
      toolName: "shell_exec",
      args: { command: "cd app && pytest -q" },
      phase: "running"
    });
    const failed = buildToolPresentation({
      toolName: "workspace_write",
      args: { path: "src/a.ts" },
      phase: "failed",
      isError: true
    });
    const checked = buildToolPresentation({
      toolName: "create_artifact",
      args: { path: "d.html" },
      phase: "completed",
      rawOutput: JSON.stringify({
        success: true,
        path: "artifacts/d.html",
        verified: "ok",
        quality: { checks: [{ status: "warn" }] }
      })
    });
    const pwd = buildToolPresentation({ toolName: "workspace_pwd", phase: "running" });
    const widget = buildToolPresentation({
      toolName: "create_inline_widget",
      args: { kind: "table", rows: [1, 2, 3] },
      phase: "completed"
    });
    expect([
      running.summary,
      failed.summary,
      checked.summary,
      pwd.summary,
      widget.subtitle
    ]).toEqual([
      "Running",
      "Failed on src/a.ts",
      "d.html · tried in the browser · Quality check: 1 note",
      "Finding the current folder",
      "3 items"
    ]);
    const steps = [running, failed, checked, pwd, widget].map((presentation, index) => ({
      id: `s${index}`,
      ...presentation
    }));
    const live = localizeLiveTurn({ turnId: "t1", steps }, "de") as {
      steps: Array<{ title: string; summary: string; subtitle?: string }>;
    };
    expect(live.steps.map((step) => step.summary)).toEqual([
      "Läuft",
      "Fehlgeschlagen bei src/a.ts",
      "d.html · im Browser ausprobiert · Qualitätsprüfung: 1 Hinweis",
      "Ermittle den aktuellen Ordner",
      "3 Einträge"
    ]);
    expect(live.steps[4]?.subtitle).toBe("3 Einträge");
    expect(live.steps[0]?.title).toBe("Führe einen Befehl aus");
  });
});

describe("outcome phrases", () => {
  const OUTCOMES = [
    ["outcome.results", { count: 1 }],
    ["outcome.results", { count: 128 }],
    ["outcome.matches", { count: 0 }],
    ["outcome.files", { count: 2 }],
    ["outcome.entries", { count: 12 }],
    ["outcome.errors", { count: 1 }],
    ["outcome.warnings", { count: 3 }],
    ["outcome.findings", { count: 14 }],
    ["outcome.records", { count: 100 }],
    ["outcome.pages", { count: 7 }],
    ["outcome.checks_passed", { passed: 12, total: 18 }],
    ["outcome.checks_all_passed", { total: 18 }],
    ["outcome.exit_code", { code: 127 }]
  ] as const;

  it("render in every language, short enough for the row's edge, with their data filled in", () => {
    for (const locale of DISPLAY_LOCALES) {
      for (const [key, args] of OUTCOMES) {
        const text = renderStepPhrase(locale, phrase(key, args));
        expect(text, `${locale} ${key}`).toBeTruthy();
        expect(text!.length, `${locale} ${key}`).toBeLessThanOrEqual(40);
        for (const value of Object.values(args)) {
          expect(text, `${locale} ${key}`).toContain(String(value));
        }
      }
    }
  });

  it("applies each language's plural rule", () => {
    expect(renderStepPhrase("en", phrase("outcome.results", { count: 1 }))).toBe("1 result");
    expect(renderStepPhrase("en", phrase("outcome.results", { count: 8 }))).toBe("8 results");
    expect(renderStepPhrase("de", phrase("outcome.entries", { count: 1 }))).toBe("1 Eintrag");
    expect(renderStepPhrase("de", phrase("outcome.entries", { count: 2 }))).toBe("2 Einträge");
    expect(renderStepPhrase("fr", phrase("outcome.errors", { count: 0 }))).toBe("0 erreur");
    expect(renderStepPhrase("fr", phrase("outcome.errors", { count: 2 }))).toBe("2 erreurs");
    expect(renderStepPhrase("es", phrase("outcome.warnings", { count: 2 }))).toBe("2 advertencias");
  });

  it("show on the wire in the connection's language where the step still holds its base text", () => {
    const step = {
      id: "s1",
      ...buildToolPresentation({
        toolName: "workspace_quality_scan",
        phase: "completed",
        rawOutput: JSON.stringify({ error_count: 2, warning_count: 1, findings: [] })
      })
    };
    expect(step.outcome).toBe("2 errors · 1 warning");
    const live = localizeLiveTurn({ turnId: "t1", steps: [step] }, "de") as {
      steps: Array<{ outcome: string }>;
    };
    expect(live.steps[0]?.outcome).toBe("2 Fehler · 1 Warnung");
    const stale = localizeLiveTurn(
      { turnId: "t1", steps: [{ ...step, outcome: "custom" }] },
      "de"
    ) as {
      steps: Array<{ outcome: string }>;
    };
    expect(stale.steps[0]?.outcome).toBe("custom");
  });
});

describe("collapse header", () => {
  it("shows the collapse header in the connection's language, titles included", () => {
    const steps = [
      {
        id: "t",
        kind: "thinking",
        phase: "completed",
        title: "Thinking",
        summary: "x",
        icon: "memory",
        thinkingDurationMs: 12_000
      },
      {
        id: "a",
        ...buildToolPresentation({
          toolName: "web_search",
          args: { query: "q" },
          phase: "completed"
        })
      },
      {
        id: "b",
        ...buildToolPresentation({
          toolName: "workspace_write",
          args: { path: "a.ts" },
          phase: "failed"
        })
      }
    ] as unknown as TurnStepSnapshot[];
    const turn = { turnId: "t1", steps, ...turnCollapseFields(steps) };
    expect(turn.collapseSummary).toBe("Thought for 12s · Searched web · Couldn’t edit");
    const live = localizeLiveTurn(turn, "de") as { collapseSummary: string };
    expect(live.collapseSummary).toBe(
      "12 s nachgedacht · Im Web gesucht · Bearbeiten fehlgeschlagen"
    );
    const stale = localizeLiveTurn({ ...turn, collapseSummary: "Custom" }, "de") as {
      collapseSummary: string;
    };
    expect(stale.collapseSummary).toBe("Custom");
  });
});

describe("sub-agent runs", () => {
  it("show the run's step rows and step-title activity in the connection's language", () => {
    let run = createSubAgentRun({
      agentId: "a1",
      name: "Kern",
      agentType: "explore",
      title: "Trace the refresh",
      brief: "Trace the refresh",
      now: 1
    });
    run = applySubAgentProgress(
      run,
      {
        kind: "tool_started",
        toolCallId: "c1",
        toolName: "web_search",
        argumentsJson: '{"query":"q"}'
      },
      2
    );
    expect(run.activity).toBe("Searching web");
    const message = {
      id: "m",
      role: "system",
      text: "▶ Sub-agent started: Kern",
      subAgentRun: run
    };
    const [localized] = localizeWireMessages([message], "es") as Array<{
      text: string;
      subAgentRun: { activity: string; steps: Array<{ title: string }> };
    }>;
    expect(localized?.subAgentRun.activity).toBe("Buscando en la web");
    expect(localized?.subAgentRun.steps[0]?.title).toBe("Buscando en la web");
    expect(localized?.text).toBe("▶ Sub-agent started: Kern");

    const prose = applySubAgentProgress(
      run,
      { kind: "turn", turn: 1, toolCalls: [], content: "Reading the config first", reasoning: "" },
      3
    );
    expect(prose.activityPhrase).toBeUndefined();
    const [kept] = localizeWireMessages([{ ...message, subAgentRun: prose }], "es") as Array<{
      subAgentRun: { activity: string };
    }>;
    expect(kept?.subAgentRun.activity).toBe("Reading the config first");
  });
});

describe("live activity lines", () => {
  it("show a running tool's activity in the connection's language, English stored", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({ toolCallId: "c1", toolName: "deep_research", args: { topic: "solar" } });
    const updates: ToolProgressUpdate[] = [];
    runWithToolProgress(
      (update) => updates.push(update),
      () =>
        reportToolProgress({
          activity: phrase("progress.round_reading", { round: 2, count: 3, hosts: "a.com, b.org" })
        })
    );
    expect(updates[0]?.activity).toBe("Round 2 · reading 3 pages (a.com, b.org)");
    tracker.progressTool("c1", updates[0]!);
    const live = localizeLiveTurn(tracker.getPresentation(), "de") as {
      steps: Array<{ activity?: string }>;
    };
    expect(live.steps[0]?.activity).toBe("Runde 2 · lese 3 Seiten (a.com, b.org)");

    tracker.progressTool("c1", { activity: "Server says: warming up" });
    const prose = localizeLiveTurn(tracker.getPresentation(), "de") as {
      steps: Array<{ activity?: string; phrases?: { activity?: unknown } }>;
    };
    expect(prose.steps[0]?.activity).toBe("Server says: warming up");
    expect(prose.steps[0]?.phrases?.activity).toBeUndefined();
  });
});

describe("a card line the catalog wrote", () => {
  const line = phrase("result.provenance.reused", {
    source: phrase("result.provenance.source_tool", {
      tool: { key: "text", args: { text: "web_search" } }
    })
  });
  const base = renderStepPhrase("en", line)!;
  const message = {
    id: "m9",
    role: "tool",
    text: "ok",
    presentation: {
      kind: "tool",
      title: "Wrote",
      summary: "a.py",
      actions: ["(no matches)", base],
      phrases: { actions: [line] }
    }
  };

  it("shows in each language beside the tool's own lines, which stay as they are", () => {
    for (const locale of DISPLAY_LOCALES.filter((l) => l !== "en")) {
      const [localized] = localizeWireMessages([message], locale) as Array<{
        presentation: { actions: string[] };
      }>;
      const [own, mine] = localized!.presentation.actions;
      expect(own).toBe("(no matches)");
      expect(mine, locale).not.toBe(base);
      expect(mine, locale).toContain("web_search");
    }
    expect(message.presentation.actions[1]).toBe(base);
  });

  it("keeps a line a later step rewrote", () => {
    const rewritten = {
      ...message,
      presentation: { ...message.presentation, actions: ["(no matches)", "edited elsewhere"] }
    };
    const [localized] = localizeWireMessages([rewritten], "de") as Array<{
      presentation: { actions: string[] };
    }>;
    expect(localized!.presentation.actions).toEqual(["(no matches)", "edited elsewhere"]);
  });
});
