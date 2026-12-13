import { describe, expect, it } from "vitest";
import {
  buildToolPresentation,
  resolveToolPresentationIcon,
  toolPresentationDisplayText
} from "./build-tool-presentation.js";
import { buildThinkingPresentation } from "./build-thinking-presentation.js";
import {
  buildTurnCollapseSummary,
  finalizeTurnPresentation
} from "./build-turn-collapse-summary.js";
import { LiveTurnTracker } from "./live-turn-tracker.js";
import { diffLiveTurnPresentation } from "../../ipc/live-turn-delta.js";
import { resolveAnswerPresentation } from "./answer-presentation-policy.js";

describe("resolveToolPresentationIcon — skill tools", () => {
  it("gives load_skill / synthesize_skill real icons from the closed vocabulary", () => {
    expect(resolveToolPresentationIcon("load_skill")).toBe("read");
    expect(resolveToolPresentationIcon("synthesize_skill")).toBe("write");
    expect(resolveToolPresentationIcon("enable_tool_group")).toBe("tool");
  });
});

describe("a stored step of a tool that is no longer offered", () => {
  it("keeps its title and icon", () => {
    expect(resolveToolPresentationIcon("image_playground_generate")).toBe("image");
    const step = buildToolPresentation({
      toolName: "image_playground_generate",
      args: { prompt: "a lighthouse at dusk" },
      phase: "completed",
      rawOutput: JSON.stringify({ success: true, images: ["/work/lighthouse-1.png"] })
    });
    expect(step.icon).toBe("image");
    expect(step.title).not.toContain("image_playground_generate");
  });
});

describe("buildToolPresentation", () => {
  it("builds structured metadata without glyph prefixes", () => {
    const presentation = buildToolPresentation({
      toolName: "workspace_read",
      args: { path: "src/auth/session.ts" },
      phase: "running"
    });
    expect(presentation.kind).toBe("tool");
    expect(presentation.icon).toBe("read");
    expect(presentation.summary).toContain("session.ts");
    expect(toolPresentationDisplayText(presentation)).not.toMatch(/^[\u2699\u25CE]/);
  });

  it("names the files a finished write wrote, also when its result is prose", () => {
    const created = buildToolPresentation({
      toolName: "workspace_create",
      args: { path: "artifacts/Trail Map.html", content: "<p>x</p>" },
      phase: "completed",
      rawOutput: "[✓] Success → artifacts/Trail Map.html"
    });
    expect(created.writtenFiles).toEqual(["artifacts/Trail Map.html"]);
    const failed = buildToolPresentation({
      toolName: "workspace_create",
      args: { path: "artifacts/Trail Map.html", content: "" },
      phase: "failed",
      isError: true,
      rawOutput: "Error: disk full"
    });
    expect(failed.writtenFiles).toBeUndefined();
    const read = buildToolPresentation({
      toolName: "workspace_read",
      args: { path: "artifacts/Trail Map.html" },
      phase: "completed",
      rawOutput: "<p>x</p>"
    });
    expect(read.writtenFiles).toBeUndefined();
  });

  it("tells a saved deliverable with open QA findings apart from a checked one", () => {
    const saved = (rawOutput: object, toolName = "create_artifact") =>
      buildToolPresentation({
        toolName,
        args: { path: "artifacts/analyse.html" },
        phase: "completed",
        rawOutput: JSON.stringify({
          success: true,
          path: "artifacts/analyse.html",
          writtenPaths: ["artifacts/analyse.html"],
          ...rawOutput
        })
      }).summary;
    // Shape of a 17-PDF chat's report: saved, five static QA warnings.
    const warn = { status: "warn", id: "theme", message: "x" };
    expect(
      saved({
        needsFixes: true,
        valid: false,
        quality: { checks: [warn, warn, warn, warn, warn, { status: "pass" }] }
      })
    ).toContain("Quality check: 5 notes");
    expect(saved({ valid: true, quality: { checks: [{ status: "pass" }] } })).toContain(
      "Quality check passed"
    );
    expect(
      saved(
        { verified: "Rendered in a headless browser…", quality: { checks: [{ status: "pass" }] } },
        "create_artifact"
      )
    ).toContain("tried in the browser");
    expect(
      saved(
        {
          status: "partial",
          dropped: [{ index: 2, kind: "sheet", reason: "sheet.from fehlt.csv" }],
          dataSources: [{ rowSources: { checked: 35, backed: 33 } }]
        },
        "create_spreadsheet"
      )
    ).toMatch(/1 not rendered · 2 rows not found in cited source$/);
    // Non-deliverable tools never get a note.
    expect(
      buildToolPresentation({
        toolName: "workspace_read",
        args: { path: "a.json" },
        phase: "completed",
        rawOutput: '{"success":true,"quality":{"checks":[]}}'
      }).summary
    ).not.toContain("QA");
  });

  it("presents frontdoor scopes as their delegated planning owner", () => {
    const map = buildToolPresentation({
      toolName: "workplan",
      args: { scope: "project_map", action: "status" },
      phase: "running"
    });
    const skeleton = buildToolPresentation({
      toolName: "workspace_read",
      args: { path: "src/app.ts", view: "skeleton" },
      phase: "running"
    });
    expect(map.title).toBe("Mapped the project");
    expect(skeleton.title).toBe("Read a file’s outline");
  });

  it("uses Viewed + image icon for vision auto-attach", () => {
    const presentation = buildToolPresentation({
      toolName: "workspace_read",
      args: { path: ".mokun/verify-screenshots/shot.png" },
      phase: "completed",
      resultKind: "vision_attach"
    });
    expect(presentation.title).toBe("Viewed");
    expect(presentation.icon).toBe("image");
    expect(presentation.subtitle).toContain("shot.png");
  });

  it("keeps request_user_input off the rail question dump", () => {
    const running = buildToolPresentation({
      toolName: "request_user_input",
      args: {
        question: "Kurze Fragen, damit das Deck passt:",
        options: [{ id: "a", label: "A" }]
      },
      phase: "running"
    });
    expect(running.title).toBe("Waiting for your answer");
    expect(running.summary).toBe("Waiting for your answer");
    expect(running.query).toBeUndefined();
    expect(running.subtitle).toBeUndefined();

    const done = buildToolPresentation({
      toolName: "request_user_input",
      args: { question: "Kurze Fragen, damit das Deck passt:" },
      phase: "completed"
    });
    expect(done.title).toBe("Asked you");
    expect(done.summary).toBe("");
  });

  it("presents shell task controls by their delegated action, without the task id", () => {
    const read = buildToolPresentation({
      toolName: "shell_task",
      args: { action: "read", task_id: "task_42" },
      phase: "completed"
    });
    const wait = buildToolPresentation({
      toolName: "shell_task",
      args: { action: "wait", task_id: "task_42" },
      phase: "running"
    });
    const input = buildToolPresentation({
      toolName: "shell_task",
      args: { action: "stdin", task_id: "task_42", input: "yes" },
      phase: "completed"
    });
    expect(read).toMatchObject({ title: "Read task output", summary: "" });
    expect(wait).toMatchObject({ title: "Waiting", summary: "Waiting" });
    expect(input).toMatchObject({ title: "Input sent to a task", summary: "" });
    for (const step of [read, wait, input]) expect(step.subtitle).toBeUndefined();
  });

  it("uses clean titles for web search and inline widgets", () => {
    const search = buildToolPresentation({
      toolName: "web_search",
      args: { query: "5 fun facts about parrots" },
      phase: "completed"
    });
    expect(search.title).toBe("Searched web");
    expect(search.summary).toContain("parrots");

    const widget = buildToolPresentation({
      toolName: "create_inline_widget",
      args: { kind: "checklist", title: "Parrot facts", items: [{ title: "a" }, { title: "b" }] },
      phase: "completed"
    });
    expect(widget.title).toBe("Parrot facts");
    expect(widget.summary).toBe("2 items");
  });

  it("formats Read with Cursor-style line range while running", () => {
    const presentation = buildToolPresentation({
      toolName: "workspace_read",
      args: { path: "packages/runtime/src/agent/presentation/types.ts", offset: 1, limit: 79 },
      phase: "running"
    });
    expect(presentation.title).toBe("Read");
    expect(presentation.subtitle).toBe("types.ts L1-79");
  });

  it("defaults Read line range to 800 when limit is omitted (in-flight)", () => {
    const presentation = buildToolPresentation({
      toolName: "workspace_read",
      args: { path: "js/core/Level.js" },
      phase: "running"
    });
    expect(presentation.subtitle).toBe("Level.js L1-800");
  });

  it("stamps completed Read with the actual window from tool output", () => {
    const presentation = buildToolPresentation({
      toolName: "workspace_read",
      args: { path: "js/core/Level.js" },
      phase: "completed",
      rawOutput: [
        "1: export class Level {}",
        "2: // end",
        "",
        "(End of file - total 2 lines)"
      ].join("\n")
    });
    expect(presentation.subtitle).toBe("Level.js L1-2");
  });

  it("omits L-range on completed Read when output has no numbered window", () => {
    const presentation = buildToolPresentation({
      toolName: "workspace_read",
      args: { path: "src" },
      phase: "completed",
      rawOutput: '{"ok":true,"path":"src","entries":["a.ts"]}'
    });
    expect(presentation.subtitle).toBe("src");
  });

  it("does not invent L-range for read_artifact", () => {
    const running = buildToolPresentation({
      toolName: "read_artifact",
      args: { path: "artifacts/demo.html" },
      phase: "running"
    });
    expect(running.subtitle).toBe("demo.html");

    const done = buildToolPresentation({
      toolName: "read_artifact",
      args: { path: "artifacts/demo.html" },
      phase: "completed",
      rawOutput: JSON.stringify({
        success: true,
        path: "artifacts/demo/index.html",
        content: "<html></html>"
      })
    });
    expect(done.subtitle).toBe("demo/index.html");
    expect(done.targetPath).toBe("artifacts/demo/index.html");
  });

  it("stamps widget item count from the capped result payload", () => {
    const running = buildToolPresentation({
      toolName: "create_inline_widget",
      args: {
        kind: "checklist",
        title: "Tasks",
        items: Array.from({ length: 20 }, (_, i) => ({ title: `t${i}` }))
      },
      phase: "running"
    });
    expect(running.summary).toBe("20 items");

    const done = buildToolPresentation({
      toolName: "create_inline_widget",
      args: {
        kind: "checklist",
        title: "Tasks",
        items: Array.from({ length: 20 }, (_, i) => ({ title: `t${i}` }))
      },
      phase: "completed",
      rawOutput: JSON.stringify({
        inlineWidget: {
          kind: "checklist",
          title: "Tasks",
          items: Array.from({ length: 12 }, (_, i) => ({ title: `t${i}` }))
        }
      })
    });
    expect(done.summary).toBe("12 items");
  });

  it("omits provisional L-range for anchor seeks", () => {
    const presentation = buildToolPresentation({
      toolName: "workspace_read",
      args: { path: "src/big.ts", anchor_line: 420 },
      phase: "running"
    });
    expect(presentation.subtitle).toBe("src/big.ts");
  });

  it("stamps web_fetch URL as targetPath so distinct fetches stay visible", () => {
    const a = buildToolPresentation({
      toolName: "web_fetch",
      args: { url: "https://example.com/docs/a" },
      phase: "completed"
    });
    const b = buildToolPresentation({
      toolName: "web_fetch",
      args: { url: "https://example.com/docs/b" },
      phase: "completed"
    });
    expect(a.targetPath).toBe("https://example.com/docs/a");
    expect(b.targetPath).toBe("https://example.com/docs/b");
    expect(a.targetPath).not.toBe(b.targetPath);
    expect(a.subtitle).toContain("example.com");
  });

  it("formats MCP tools as rail titles with useful subtitles", () => {
    const presentation = buildToolPresentation({
      toolName: "mcp_workflow_search",
      args: { query: "invoice approval" },
      phase: "running"
    });
    expect(presentation.title).toBe("Workflow · Search");
    expect(presentation.subtitle).toContain("invoice approval");
    expect(presentation.icon).toBe("mcp");
  });

  it("puts web_search query in the subtitle", () => {
    const presentation = buildToolPresentation({
      toolName: "web_search",
      args: { query: "Q3 game art references" },
      phase: "running"
    });
    expect(presentation.title).toBe("Searching web");
    expect(presentation.subtitle).toContain("Q3 game art references");
  });

  it("shows the extracted query of any tool as the subtitle, cut to one line", () => {
    const long = "invoices from the Hartmann account that were paid late during the spring quarter";
    for (const toolName of ["recall_memories", "workspace_search"]) {
      const subtitle = buildToolPresentation({
        toolName,
        args: { query: long },
        phase: "completed"
      }).subtitle;
      expect(subtitle).toBe(`${long.slice(0, 71)}…`);
    }
    expect(
      buildToolPresentation({
        toolName: "recall_memories",
        args: { query: "tax return 2025" },
        phase: "completed"
      }).subtitle
    ).toBe("tax return 2025");
  });

  it("keeps the asked question out of the rail subtitle", () => {
    const presentation = buildToolPresentation({
      toolName: "request_user_input",
      args: { question: "Which logo do you prefer?" },
      phase: "running"
    });
    expect(presentation.subtitle).toBeUndefined();
  });

  it("uses past-tense titles when tools complete", () => {
    expect(
      buildToolPresentation({
        toolName: "workspace_create",
        args: { path: "a.ts" },
        phase: "completed"
      }).title
    ).toBe("Created");
    expect(
      buildToolPresentation({
        toolName: "web_search",
        args: { query: "x" },
        phase: "completed"
      }).title
    ).toBe("Searched web");
  });

  it("formats git, shell, knowledge, and artifact tools for the rail", () => {
    expect(
      buildToolPresentation({
        toolName: "git_commit",
        args: { message: "fix rail labels" },
        phase: "completed"
      }).title
    ).toBe("Saved changes to the project history");
    expect(
      buildToolPresentation({
        toolName: "git_commit",
        args: { message: "fix rail labels" },
        phase: "completed"
      }).subtitle
    ).toContain("fix rail labels");

    expect(
      buildToolPresentation({
        toolName: "shell_exec",
        args: { command: "npm test" },
        phase: "running"
      })
    ).toMatchObject({
      title: "Running a command",
      summary: "Running",
      command: "npm test",
      program: "npm"
    });
    expect(
      buildToolPresentation({
        toolName: "shell_exec",
        args: { command: "npm test" },
        phase: "running"
      }).subtitle
    ).toBeUndefined();

    expect(
      buildToolPresentation({
        toolName: "shell_exec",
        argsPreview: '{"command":"python scripts/build_deck.py --route b"',
        phase: "completed"
      })
    ).toMatchObject({
      title: "Ran a command",
      summary: "",
      command: "python scripts/build_deck.py --route b",
      program: "python"
    });

    expect(
      buildToolPresentation({
        toolName: "shell_start",
        args: { command: "npm run dev", cwd: "apps/web" },
        phase: "completed"
      })
    ).toMatchObject({
      title: "Running in the background",
      summary: "Background",
      command: "npm run dev",
      program: "npm",
      subtitle: "apps/web"
    });

    expect(
      buildToolPresentation({
        toolName: "search_project_knowledge",
        args: { query: "auth flow" },
        phase: "completed"
      })
    ).toMatchObject({
      title: "Searched knowledge",
      subtitle: expect.stringContaining("auth flow"),
      icon: "search"
    });

    // A call of a retired tool name in an old session still presents, generically.
    expect(() =>
      buildToolPresentation({
        toolName: "create_dashboard_artifact",
        args: { path: "artifacts/compare.html" },
        phase: "completed"
      })
    ).not.toThrow();

    expect(
      buildToolPresentation({
        toolName: "workspace_quality_scan",
        args: {},
        phase: "running"
      }).title
    ).toBe("Ran a quality check");
  });
});

describe("LiveTurnTracker", () => {
  it("ships the collapse header with the LIVE snapshot, not only the finalized one", () => {
    // The GUI used to re-derive this label while a turn ran, and the two
    // implementations drifted: an image step counted as a "read" there and as
    // "other" here, so the header changed text the moment the turn ended.
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.upsertTool({
      toolCallId: "call_img",
      toolName: "workspace_read",
      args: { path: "pets/cat.png" }
    });
    const live = tracker.getPresentation();
    expect(live?.collapseSummary).toBeTruthy();

    const finished = finalizeTurnPresentation(tracker.clear()!);
    expect(buildTurnCollapseSummary(finished.steps)).toBe(live?.collapseSummary);
  });

  it("ships filesChanged with the live snapshot too", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.upsertTool({
      toolCallId: "call_w",
      toolName: "workspace_create",
      args: { path: "src/new.ts" }
    });
    tracker.completeTool("call_w", "completed", { additions: 3, deletions: 0 });
    const live = tracker.getPresentation();
    expect(live?.filesChanged?.files.map((f) => f.path)).toEqual(["src/new.ts"]);
  });

  it("keeps an unchanged live filesChanged identical so liveTurnDelta stays empty", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.upsertTool({
      toolCallId: "call_w",
      toolName: "workspace_create",
      args: { path: "src/new.ts" }
    });
    tracker.completeTool("call_w", "completed", { additions: 3, deletions: 0 });
    const first = tracker.getPresentation();
    const second = tracker.getPresentation();
    expect(second?.filesChanged).toBe(first?.filesChanged);
    expect(diffLiveTurnPresentation(first, second)).toEqual({ kind: "none" });

    tracker.upsertTool({
      toolCallId: "call_e",
      toolName: "workspace_create",
      args: { path: "src/other.ts" }
    });
    tracker.completeTool("call_e", "completed", { additions: 1, deletions: 1 });
    const third = tracker.getPresentation();
    expect(third?.filesChanged).not.toBe(second?.filesChanged);
    expect(third?.filesChanged?.files).toHaveLength(2);
  });

  it("appends muted answer status between tools", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.appendAnswerStatus("I'll try the knowledge base instead.", "m1");
    tracker.upsertTool({
      toolCallId: "call_1",
      toolName: "mcp_workflow_search",
      args: { query: "omnicourse" }
    });
    const kinds = tracker.getPresentation()?.steps.map((step) => step.kind);
    expect(kinds).toEqual(["answer", "tool"]);
    expect(tracker.getPresentation()?.steps[0]?.summary).toContain("knowledge base");
  });

  it("keeps long mid-turn narration whole on the rail", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    const prose = `${"Step by step. ".repeat(400)}Done with the plan.`;
    tracker.appendAnswerStatus(prose, "m1");
    expect(prose.length).toBeGreaterThan(4_000);
    expect(tracker.getPresentation()?.steps[0]?.summary).toBe(prose);
  });

  it("inserts mid-turn narration above streaming tool previews", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.upsertThinking("Planning file layout.");
    tracker.upsertTool({
      toolCallId: "call_write_1",
      toolName: "workspace_create",
      args: { path: "data.js" },
      argsPreview: '{"path":"data.js"}'
    });
    tracker.upsertTool({
      toolCallId: "call_write_2",
      toolName: "workspace_create",
      args: { path: "styles.css" },
      argsPreview: '{"path":"styles.css"}'
    });
    tracker.appendAnswerStatus(
      "Now let me create all the files. I'll start with the data, styles, and HTML.",
      "m1"
    );
    const steps = tracker.getPresentation()?.steps ?? [];
    expect(steps.map((step) => step.kind)).toEqual(["thinking", "answer", "tool", "tool"]);
    expect(steps[1]?.summary).toContain("create all the files");
    expect(steps[2]?.phase).toBe("running");
  });

  it("interleaves thinking and tool steps", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.upsertThinking("Let me inspect the repo first.");
    tracker.upsertTool({
      toolCallId: "call_1",
      toolName: "workspace_read",
      args: { path: "README.md" },
      argsPreview: '{"path":"README.md"}'
    });
    tracker.completeTool("call_1", "completed");
    const live = tracker.getPresentation();
    expect(live?.steps.map((step) => step.kind)).toEqual(["thinking", "tool"]);
    expect(live?.steps[1]?.phase).toBe("completed");
  });

  it("does not reopen completed thinking when late reasoning arrives during a tool", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.upsertThinking("Planning the layout.");
    tracker.upsertTool({
      toolCallId: "call_1",
      toolName: "workspace_ls",
      args: { path: "." },
      argsPreview: '{"path":"."}'
    });
    expect(tracker.getPresentation()?.steps[0]?.phase).toBe("completed");
    tracker.upsertThinking("Planning the layout.\nLate trailing token.");
    const live = tracker.getPresentation();
    expect(live?.steps.filter((step) => step.kind === "thinking")).toHaveLength(1);
    expect(live?.steps[0]?.phase).toBe("completed");
    expect(live?.steps[0]?.reasoning).toBe("Planning the layout.");
  });

  it("starts a new thinking episode when reasoning follows a content boundary", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.upsertThinking("First pass.");
    tracker.completeThinking();
    const firstThought = tracker.getPresentation()?.steps[0];
    expect(firstThought?.id).toBeTruthy();
    const completedAt = firstThought?.completedAt;
    expect(completedAt).toBeTypeOf("number");

    tracker.upsertThinking("First pass continued.");
    const live = tracker.getPresentation();
    const thoughts = live?.steps.filter((step) => step.kind === "thinking") ?? [];
    expect(thoughts).toHaveLength(2);
    expect(thoughts[0]).toMatchObject({
      id: firstThought?.id,
      phase: "completed",
      completedAt,
      reasoning: "First pass."
    });
    expect(thoughts[1]).toMatchObject({
      phase: "running",
      reasoning: "First pass continued."
    });
    expect(thoughts[1]?.id).not.toBe(thoughts[0]?.id);
  });

  it("stamps the complete final reasoning body onto the finished thought", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.upsertThinking("…latest preview");
    tracker.completeThinking();

    tracker.completeThinking("The complete reasoning stream, including its earlier context.");

    expect(tracker.getPresentation()?.steps[0]?.reasoning).toBe(
      "The complete reasoning stream, including its earlier context."
    );
    expect(tracker.getPresentation()?.steps[0]?.phase).toBe("completed");
  });

  it("creates a distinct live thought after each content boundary", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.upsertThinking("Planning.");
    expect(tracker.getPresentation()?.steps[0]?.phase).toBe("running");

    tracker.completeThinking();
    expect(tracker.getPresentation()?.steps[0]?.phase).toBe("completed");

    tracker.upsertThinking("Planning more.");
    expect(tracker.getPresentation()?.steps.map((step) => step.phase)).toEqual([
      "completed",
      "running"
    ]);

    tracker.completeThinking();
    tracker.upsertThinking("Planning even more.");
    const thoughts = tracker.getPresentation()?.steps ?? [];
    expect(thoughts.map((step) => step.phase)).toEqual(["completed", "completed", "running"]);
    expect(thoughts.map((step) => step.reasoning)).toEqual([
      "Planning.",
      "Planning more.",
      "Planning even more."
    ]);
  });

  it("starts a new live thought after a tool boundary completes the prior episode", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.upsertThinking("Inspecting the project.");
    const firstThoughtId = tracker.getPresentation()?.steps[0]?.id;

    tracker.upsertTool({ toolCallId: "call_1", toolName: "workspace_ls" });
    tracker.completeTool("call_1");
    tracker.upsertThinking("Reasoning after the tool result.");

    const thoughts =
      tracker.getPresentation()?.steps.filter((step) => step.kind === "thinking") ?? [];
    expect(thoughts).toHaveLength(2);
    expect(thoughts[0]).toMatchObject({
      id: firstThoughtId,
      phase: "completed",
      reasoning: "Inspecting the project."
    });
    expect(thoughts[1]).toMatchObject({
      phase: "running",
      reasoning: "Reasoning after the tool result."
    });
    expect(thoughts[1]?.id).not.toBe(firstThoughtId);
  });

  it("attaches additions/deletions when completing a write tool", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.upsertTool({
      toolCallId: "call_1",
      toolName: "workspace_replace",
      args: { path: "a.ts" },
      argsPreview: '{"path":"a.ts"}'
    });
    tracker.completeTool("call_1", "completed", { additions: 12, deletions: 4 });
    const step = tracker.getPresentation()?.steps[0];
    expect(step?.additions).toBe(12);
    expect(step?.deletions).toBe(4);
    expect(step?.phase).toBe("completed");
  });

  it("attaches uiDiff onto the step when completing a write tool", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.upsertTool({
      toolCallId: "call_d",
      toolName: "workspace_edit",
      args: { path: "a.ts" },
      argsPreview: '{"path":"a.ts"}'
    });
    const diff = "--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+new";
    tracker.completeTool(
      "call_d",
      "completed",
      { additions: 1, deletions: 1 },
      { title: "Edited", summary: "a.ts", diff }
    );
    expect(tracker.getPresentation()?.steps[0]?.diff).toBe(diff);
  });

  it("starts a new thinking step after tools complete", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.upsertThinking("Inspect workspace.");
    tracker.upsertTool({
      toolCallId: "call_1",
      toolName: "workspace_ls",
      args: { path: "." },
      argsPreview: '{"path":"."}'
    });
    tracker.completeTool("call_1", "completed");
    tracker.upsertThinking("Now scaffold files.");
    const live = tracker.getPresentation();
    expect(live?.steps.filter((step) => step.kind === "thinking")).toHaveLength(2);
  });

  it("seeds completed transcript tools after a mid-turn clear so the rail cannot blank", () => {
    const tracker = new LiveTurnTracker(() => [
      {
        kind: "tool",
        toolCallId: "call_old",
        toolName: "shell_exec",
        presentation: { title: "Ran", summary: "ls" },
        startedAt: 1000,
        completedAt: 1100
      }
    ]);
    tracker.upsertTool({
      toolCallId: "call_new",
      toolName: "shell_exec",
      argsPreview: "npm install"
    });
    const live = tracker.getPresentation();
    expect(live?.steps.map((step) => step.toolCallId)).toEqual(["call_old", "call_new"]);
    expect(live?.steps[0]?.phase).toBe("completed");
    expect(live?.steps[1]?.phase).toBe("running");
  });

  it("keeps prose the run continued past between its tools when the rail restarts", () => {
    // Text-only turn ends the rail (handed off to that answer), then the run
    // continues with more tools. The prose must stay ABOVE the new tools —
    // a tools-only seed left it as a bubble below the whole rail.
    const first = new LiveTurnTracker();
    first.upsertTool({ toolCallId: "call_a", toolName: "workspace_read", args: { path: "a.ts" } });
    first.completeTool("call_a", "completed");
    const handedOff = first.clear()!;

    const tracker = new LiveTurnTracker(() => [
      { kind: "tool", toolCallId: "call_a", toolName: "workspace_read" },
      { kind: "segment", steps: handedOff.steps },
      { kind: "answer", text: "Now I have everything. Building the site.", messageId: "m1" }
    ]);
    tracker.upsertThinking("Next: write index.html.");
    tracker.upsertTool({
      toolCallId: "call_b",
      toolName: "workspace_create",
      args: { path: "index.html" }
    });
    const steps = tracker.getPresentation()?.steps ?? [];
    expect(steps.map((step) => step.kind)).toEqual(["tool", "answer", "thinking", "tool"]);
    // The handed-off segment keeps its step ids (no client remount).
    expect(steps[0]?.id).toBe(handedOff.steps[0]?.id);
    expect(steps[1]?.summary).toContain("Building the site");
  });

  it("does not repeat prose a seeded rail already carries", () => {
    const tracker = new LiveTurnTracker(() => [
      { kind: "tool", toolCallId: "call_a", toolName: "workspace_read" },
      { kind: "answer", text: "Let me check the tests.", messageId: "m7" }
    ]);
    tracker.appendAnswerStatus("Let me check the tests.", "m7");
    const steps = tracker.getPresentation()?.steps ?? [];
    expect(steps.map((step) => step.kind)).toEqual(["tool", "answer"]);
    expect(steps[1]?.messageId).toBe("m7");
  });

  it("stamps the message each answer step paints", () => {
    const tracker = new LiveTurnTracker();
    tracker.reset();
    tracker.appendAnswerStatus("Reading the config.", "m3");
    expect(tracker.getPresentation()?.steps[0]?.messageId).toBe("m3");
  });

  it("puts mid-turn prose below a stale running step of an earlier batch", () => {
    const tracker = new LiveTurnTracker();
    tracker.beginModelTurn();
    tracker.upsertTool({ toolCallId: "call_todo", toolName: "update_todo_list" });
    // No result ever settled this step — it must not pull later prose above it.
    tracker.beginModelTurn();
    tracker.upsertTool({
      toolCallId: "call_next",
      toolName: "workspace_read",
      args: { path: "a.ts" }
    });
    tracker.appendAnswerStatus("Now reading the source.", "m2");
    const steps = tracker.getPresentation()?.steps ?? [];
    expect(steps.map((step) => step.toolCallId ?? step.kind)).toEqual([
      "call_todo",
      "answer",
      "call_next"
    ]);
  });
});

describe("resolveAnswerPresentation", () => {
  it("settles an answer that was committed without live text", () => {
    const decision = resolveAnswerPresentation({
      streamRevealMode: "smooth",
      didRevealLiveAnswerText: false,
      hasCommittedAnswer: true,
      committedAnswerText: "Final answer"
    });
    expect(decision.useSettlingReveal).toBe(true);
  });

  it("keeps the instant reveal mode", () => {
    const decision = resolveAnswerPresentation({
      streamRevealMode: "instant",
      didRevealLiveAnswerText: false,
      hasCommittedAnswer: false,
      committedAnswerText: ""
    });
    expect(decision.revealMode).toBe("instant");
  });
});

describe("buildTurnCollapseSummary", () => {
  it("prefers thought duration and tool titles for short turns", () => {
    const summary = buildTurnCollapseSummary([
      {
        id: "t1",
        kind: "thinking",
        phase: "completed",
        title: "Thinking",
        summary: "Planning",
        icon: "tool",
        thinkingDurationMs: 2400
      },
      {
        id: "t2",
        kind: "tool",
        phase: "completed",
        title: "Searched web",
        summary: "ice cream facts",
        icon: "search"
      }
    ]);
    expect(summary).toBe("Thought for 2s · Searched web");
  });

  it("collapses repeated search titles like Edited N files", () => {
    const summary = buildTurnCollapseSummary([
      {
        id: "s1",
        kind: "tool",
        phase: "completed",
        title: "Searched web",
        summary: "anna facts",
        icon: "search"
      },
      {
        id: "s2",
        kind: "tool",
        phase: "completed",
        title: "Searched web",
        summary: "anna name",
        icon: "search"
      }
    ]);
    expect(summary).toBe("Searched the web 2 times");
  });

  it("compacts long tool lists into Cursor-style action counts", () => {
    const tools = Array.from({ length: 5 }, (_, i) => ({
      id: `w${i}`,
      kind: "tool" as const,
      phase: "completed" as const,
      title: `Creating file ${i}`,
      summary: `f${i}.css`,
      icon: "write" as const
    }));
    const summary = buildTurnCollapseSummary([
      {
        id: "t1",
        kind: "thinking",
        phase: "completed",
        title: "Thinking",
        summary: "plan",
        icon: "tool",
        thinkingDurationMs: 5000
      },
      ...tools
    ]);
    expect(summary).toBe("Thought for 5s · Edited 5 files");
  });

  it("finalizes running steps", () => {
    const finished = finalizeTurnPresentation({
      turnId: "turn_1",
      startedAt: 1,
      steps: [
        {
          id: "s1",
          kind: "tool",
          phase: "running",
          title: "Searched web",
          summary: "q",
          icon: "search"
        }
      ]
    });
    expect(finished.steps[0]?.phase).toBe("completed");
    expect(finished.steps[0]?.completedAt).toBeTypeOf("number");
  });

  it("marks in-flight steps cancelled when a turn is stopped", () => {
    const finished = finalizeTurnPresentation(
      {
        turnId: "turn_cancelled",
        startedAt: 1,
        steps: [
          {
            id: "s1",
            kind: "tool",
            phase: "running",
            title: "Running analysis",
            summary: "run_analysis",
            icon: "tool"
          }
        ]
      },
      "cancelled"
    );
    expect(finished.steps[0]?.phase).toBe("cancelled");
    expect(buildTurnCollapseSummary(finished.steps)).toContain("cancelled");
  });

  it("coalesces adjacent thinking steps on finalize", () => {
    const finished = finalizeTurnPresentation({
      turnId: "turn_1",
      startedAt: 1,
      steps: [
        {
          id: "t1",
          kind: "thinking",
          phase: "completed",
          title: "Thinking",
          summary: "Plan A",
          icon: "tool",
          reasoning: "Plan A",
          thinkingDurationMs: 1200
        },
        {
          id: "t2",
          kind: "thinking",
          phase: "completed",
          title: "Thinking",
          summary: "Plan B",
          icon: "tool",
          reasoning: "Plan A\nPlan B",
          thinkingDurationMs: 800
        }
      ]
    });
    expect(finished.steps).toHaveLength(1);
    expect(finished.steps[0]?.reasoning).toContain("Plan B");
    expect(finished.steps[0]?.thinkingDurationMs).toBe(2000);
  });

  it("attaches filesChanged summary for write steps", () => {
    const finished = finalizeTurnPresentation({
      turnId: "turn_1",
      startedAt: 1,
      steps: [
        {
          id: "w1",
          kind: "tool",
          phase: "completed",
          title: "Edited ChatView.swift",
          summary: "edit",
          icon: "write",
          toolName: "workspace_replace",
          targetPath: "packages/swift-gui/Mokun/Views/ChatView.swift",
          additions: 9,
          deletions: 18
        },
        {
          id: "w2",
          kind: "tool",
          phase: "completed",
          title: "Edited ChatView.swift",
          summary: "edit",
          icon: "write",
          toolName: "workspace_replace",
          targetPath: "packages/swift-gui/Mokun/Views/ChatView.swift",
          additions: 3,
          deletions: 2
        },
        {
          id: "r1",
          kind: "tool",
          phase: "completed",
          title: "Read foo.ts",
          summary: "read",
          icon: "read",
          toolName: "workspace_read",
          targetPath: "foo.ts"
        }
      ]
    });
    expect(finished.filesChanged?.files).toHaveLength(1);
    expect(finished.filesChanged?.files[0]).toMatchObject({
      displayName: "ChatView.swift",
      additions: 12,
      deletions: 20
    });
    expect(finished.filesChanged?.totalAdditions).toBe(12);
    expect(finished.filesChanged?.totalDeletions).toBe(20);
  });
});

describe("buildThinkingPresentation", () => {
  it("summarizes the first reasoning line", () => {
    const presentation = buildThinkingPresentation({
      reasoningPreview: "First I will scan the workspace.\nThen edit files."
    });
    expect(presentation.kind).toBe("thinking");
    expect(presentation.summary).toContain("scan the workspace");
  });
});

describe("writtenFiles (created-file cards, Phase 7)", () => {
  it("carries the result's written deliverables without spec sidecars", () => {
    const presentation = buildToolPresentation({
      toolName: "create_document",
      phase: "completed",
      args: { title: "Bericht" },
      rawOutput: JSON.stringify({
        success: true,
        path: "/Users/me/Projekt/Bericht.docx",
        writtenPaths: [
          "/Users/me/Projekt/Bericht.docx",
          ".mokun/office-sidecars/ab.spec.json",
          "artifacts/x.docx.spec.json"
        ]
      })
    });
    expect(presentation.writtenFiles).toEqual(["/Users/me/Projekt/Bericht.docx"]);
    const failed = buildToolPresentation({
      toolName: "create_document",
      phase: "failed",
      isError: true,
      rawOutput: JSON.stringify({ success: false, writtenPaths: ["a.docx"] })
    });
    expect(failed.writtenFiles).toBeUndefined();
  });
});
