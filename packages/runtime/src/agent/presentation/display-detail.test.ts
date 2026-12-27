import { describe, expect, it } from "vitest";

import { appendToolVisionMarker } from "../../tools/tool-result-vision.js";
import type { ImageAttachment } from "../../image/types.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { migrateTurnPresentations } from "./turn-presentation-migrate.js";
import { localizeWireMessages } from "./localize-wire.js";
import type { StepDetail } from "../../contracts/step-detail-types.js";
import { withFullStepDetail } from "../../ipc/step-detail-fetch.js";
import { MAX_STEP_FAILURE_WIRE_CHARS, TurnFidelityPlane } from "../../ipc/turn-fidelity-plane.js";
import { attachDualChannelTrailer, splitDualChannelTrailer } from "../airlock/dual-channel.js";
import { deriveDefaultDualChannel } from "../airlock/default-dual-channel.js";
import { deriveStepDetail } from "./display-detail.js";
import { renderHarnessAnswer } from "../airlock/outcome-renderer.js";
import { finalizeToolCallThroughAirlock } from "../airlock/tool-airlock.js";

const derive = (
  toolName: string,
  output: string,
  args?: Record<string, unknown>,
  failed = false
): StepDetail | undefined => deriveStepDetail({ toolName, output, args, failed });

const image = (originalPath: string): ImageAttachment => ({
  id: "img_1",
  sessionId: "s1",
  originalPath,
  tempPath: "/tmp/img_1.png",
  mimeType: "image/png",
  extension: ".png",
  sizeBytes: 1,
  width: 1280,
  height: 720,
  createdAt: 1
});

const factValues = (detail: StepDetail | undefined) =>
  Object.fromEntries((detail?.facts ?? []).map((fact) => [fact.label, fact.value]));

describe("generic results", () => {
  it("turn known scalar keys into labelled facts and drop the plumbing", () => {
    const detail = derive(
      "web_fetch",
      JSON.stringify({
        success: true,
        action: "fetch",
        mode: "page",
        schemaVersion: 2,
        manifest: { id: "m1" },
        url: "https://garden.example/compost",
        title: "Compost basics",
        status: 200,
        size: 20480,
        note: "cached",
        requestId: "r-77"
      })
    );
    expect(factValues(detail)).toEqual({
      URL: "https://garden.example/compost",
      Title: "Compost basics",
      Size: "20.0KB",
      "HTTP status": "200"
    });
    expect(JSON.stringify(detail)).not.toMatch(/schemaVersion|manifest|requestId|cached/);
  });

  it("lists deleted paths and ignores a textual status", () => {
    const detail = derive(
      "workspace_delete",
      JSON.stringify({ success: true, status: "ok", deleted: ["old/a.txt", "old/b.txt"] })
    );
    expect(factValues(detail)).toEqual({ Deleted: "old/a.txt, old/b.txt" });
  });

  it("has no detail when the tool has nothing beyond its row", () => {
    expect(derive("garden_lookup", "Compost is ready.")).toBeUndefined();
    expect(derive("workspace_write", JSON.stringify({ success: true, action: "write" }))).toBe(
      undefined
    );
    expect(derive("browser", JSON.stringify({ success: true, action: "click" }))).toBeUndefined();
  });

  it("reads the flat key: value lines an older session stored as its body", () => {
    const detail = derive(
      "web_fetch",
      "success: true\naction: fetch\nurl: https://x.test/a\nstatus: 404"
    );
    expect(factValues(detail)).toEqual({ URL: "https://x.test/a", "HTTP status": "404" });
  });
});

describe("browser", () => {
  it("shows the page title and URL after a navigation", () => {
    const detail = derive(
      "browser",
      JSON.stringify({
        success: true,
        action: "navigate",
        url: "https://garden.example/beds",
        title: "Raised beds"
      })
    );
    expect(factValues(detail)).toEqual({
      URL: "https://garden.example/beds",
      Title: "Raised beds"
    });
  });

  it("shows evaluate, read_text, snapshot and find results as output", () => {
    const evaluate = derive(
      "browser",
      JSON.stringify({ success: true, action: "evaluate", result: "[1,2,3]" })
    );
    expect(evaluate?.output).toMatchObject({ preview: "[1,2,3]", rawLabel: "Show raw output" });
    const text = derive(
      "browser",
      JSON.stringify({
        success: true,
        action: "read_text",
        url: "https://a.test",
        title: "A",
        text: "Hello beds",
        truncated: false
      })
    );
    expect(text?.output?.preview).toBe("Hello beds");
    const snapshot = derive(
      "browser",
      JSON.stringify({
        success: true,
        action: "snapshot",
        url: "https://a.test",
        title: "A",
        snapshot: '- button "Save" [ref=e1]'
      })
    );
    expect(snapshot?.output?.preview).toContain("button");
    const find = derive(
      "browser",
      JSON.stringify({
        success: true,
        action: "find",
        count: 2,
        matches: ["e1 link Home", "e2 link About"],
        truncated: false
      })
    );
    expect(find?.output?.preview).toBe("e1 link Home\ne2 link About");
  });

  it("reads the last step's payload of a batch", () => {
    const detail = derive(
      "browser",
      JSON.stringify({
        success: true,
        action: "batch",
        steps: 2,
        ran: 2,
        results: ["1 click", "2 read_text"],
        output: { text: "Done planting" }
      })
    );
    expect(detail?.output?.preview).toBe("Done planting");
  });

  it("shows a screenshot with its page facts and the picture, from the vision marker", () => {
    const json = JSON.stringify({
      success: true,
      action: "screenshot",
      url: "https://garden.example",
      title: "Home",
      width: 1280,
      height: 720,
      screenshot_path: ".mokun/verify-screenshots/verify-1.png"
    });
    const body = appendToolVisionMarker(
      `${json}\n[Browser screenshot attached for vision: 1280x720]`,
      [image("/work/garden/.mokun/verify-screenshots/verify-1.png")]
    );
    const detail = derive("browser", body);
    expect(factValues(detail)).toMatchObject({
      URL: "https://garden.example",
      Dimensions: "1280×720"
    });
    expect(detail?.images).toEqual(["/work/garden/.mokun/verify-screenshots/verify-1.png"]);
  });

  it("falls back to the relative path when no marker was attached", () => {
    const detail = derive(
      "browser",
      JSON.stringify({
        success: true,
        action: "screenshot",
        url: "u",
        title: "t",
        screenshot_path: ".mokun/verify-screenshots/verify-2.png"
      })
    );
    expect(detail?.images).toEqual([".mokun/verify-screenshots/verify-2.png"]);
  });
});

describe("workspace_browser_verify", () => {
  const report = {
    success: true,
    behavioral_complete: true,
    url: "http://localhost:5173/",
    page_title: "Seed planner",
    summary: "Behavioral browser verify passed (index.html).",
    auto_merged: true,
    auto_merged_asserts: [{ phase: "load", label: "visible" }],
    evaluate_results: [
      { success: true, label: "grid has 12 cells", expression: "cells.length === 12" },
      { success: true, expression: "document.title.length > 0" }
    ],
    click_results: [{ success: true, description: "Add bed button", selector: "#add" }],
    console_errors: [],
    screenshot_path: ".mokun/verify-screenshots/verify-9.png"
  };

  it("lists the page, every check as pass / fail and the screenshot, without OK: leads", () => {
    const detail = derive("workspace_browser_verify", JSON.stringify(report));
    expect(factValues(detail)).toEqual({
      URL: "http://localhost:5173/",
      Title: "Seed planner"
    });
    expect(detail?.checks).toEqual([
      { label: "grid has 12 cells", passed: true },
      { label: "document.title.length > 0", passed: true, code: true },
      { label: "Add bed button", passed: true }
    ]);
    expect(detail?.failure).toBeUndefined();
    expect(detail?.images).toEqual([".mokun/verify-screenshots/verify-9.png"]);
    expect(JSON.stringify(detail)).not.toMatch(/OK:|Auto-merged/);
  });

  it("puts failed checks first with their reason, and the check says why the run failed", () => {
    const detail = derive(
      "workspace_browser_verify",
      JSON.stringify({
        ...report,
        success: false,
        summary: "Browser verify failed: click 1 (#sound) failed: Timeout 8000ms exceeded.",
        click_results: [{ success: false, selector: "#sound", error: "Timeout 8000ms exceeded." }]
      }),
      undefined,
      true
    );
    expect(detail?.checks?.[0]).toEqual({
      label: "#sound",
      passed: false,
      code: true,
      note: "Timeout 8000ms exceeded."
    });
    expect(detail?.failure).toBeUndefined();
    expect(detail?.images).toHaveLength(1);
  });

  it("keeps the failure text when no failed check says why, or a root cause was found", () => {
    const silent = derive(
      "workspace_browser_verify",
      JSON.stringify({
        ...report,
        success: false,
        summary: "Page failed: a button never appeared."
      }),
      undefined,
      true
    );
    expect(silent?.failure).toBe("Page failed: a button never appeared.");
    const rooted = derive(
      "workspace_browser_verify",
      JSON.stringify({
        ...report,
        success: false,
        summary: 'Browser verify failed — ROOT CAUSE: "x is not defined" at app.js:3.',
        diagnosis: { root_cause: { message: "x is not defined" }, collapsed_warnings: [] },
        click_results: [{ success: false, selector: "#go", error: "Timeout" }]
      }),
      undefined,
      true
    );
    expect(rooted?.failure).toMatch(/ROOT CAUSE/);
  });
});

describe("output tools", () => {
  it("shows search hits and nothing for a search without hits", () => {
    const hits = "src/beds.ts:12: plantBed()\nsrc/beds.ts:30: removeBed()";
    expect(derive("workspace_search", hits)?.output?.preview).toBe(hits);
    expect(derive("workspace_search", "(no matches)")).toBeUndefined();
  });

  it("shows shell output verbatim with command and exit code, cleaned of terminal escapes", () => {
    const detail = derive(
      "shell_exec",
      "\u001b[32mPASS\u001b[0m beds.test.ts\r\n 3 passed\n(tests found nothing to fix; exit 0)",
      { command: "npm test" }
    );
    expect(detail?.output).toEqual({
      preview: "PASS beds.test.ts\n 3 passed\n(tests found nothing to fix; exit 0)",
      truncated: false,
      command: "npm test",
      exitCode: 0
    });
  });

  it("reads a background task's output field and exit code", () => {
    const detail = derive(
      "shell_read",
      JSON.stringify({
        success: true,
        task_id: "t1",
        status: "exited",
        exit_code: 2,
        output: "line one\nline two"
      }),
      { task_id: "t1" }
    );
    expect(detail?.output).toMatchObject({ preview: "line one\nline two", exitCode: 2 });
  });

  it("cuts the preview and flags it; Infinity returns the whole output", () => {
    const long = Array.from({ length: 200 }, (_, i) => `row ${i}`).join("\n");
    const cut = deriveStepDetail({
      toolName: "shell_exec",
      output: long,
      args: { command: "ls" },
      failed: false
    });
    expect(cut?.output?.truncated).toBe(true);
    expect(cut?.output?.preview.length).toBeLessThanOrEqual(480);
    const whole = deriveStepDetail(
      { toolName: "shell_exec", output: long, args: { command: "ls" }, failed: false },
      Infinity
    );
    expect(whole?.output?.preview).toBe(long);
    expect(whole?.output?.truncated).toBe(false);
  });

  it("shows an MCP result as output and never the call's arguments", () => {
    const detail = derive("mcp_pantry_lookup", "3 jars of tomato sauce", {
      item: "tomato sauce",
      secret: "arg-only"
    });
    expect(detail?.output?.preview).toBe("3 jars of tomato sauce");
    expect(JSON.stringify(detail)).not.toContain("arg-only");
  });
});

describe("failures", () => {
  it("keeps the whole error without the outcome lead", () => {
    const long = `${"x".repeat(900)} end`;
    const detail = derive(
      "shell_exec",
      `Failed: Error: command exited with code 1\n${long}`,
      { command: "make" },
      true
    );
    expect(detail).toEqual({ failure: `command exited with code 1\n${long}` });
  });

  it("shows a numbered file body as the read's output, even one line long", () => {
    const body = "1: alpha\n2: beta\n(End of file - total 2 lines)";
    expect(derive("workspace_read", body, { path: "notes.txt" })).toEqual({
      output: { preview: body, truncated: false }
    });
    expect(
      derive("workspace_read", "7#K4: only line", { path: "notes.txt" })?.output?.preview
    ).toBe("7#K4: only line");
  });

  it("reads a JSON error and its hint, with no images", () => {
    const detail = derive(
      "workspace_read",
      JSON.stringify({
        success: false,
        error: "File not found: beds.png",
        hint: "List the folder first."
      }),
      { path: "beds.png" },
      true
    );
    expect(detail).toEqual({ failure: "File not found: beds.png\nList the folder first." });
  });

  it("shows the message of a thrown diagnostic, not its envelope", () => {
    const envelope = JSON.stringify({
      kind: "diagnostic",
      class: "match_miss",
      message: "edit_file failed: old_string not found in notes.txt",
      nextAction: "targeted_read",
      evidence: { path: "notes.txt", preview: "1| alpha" },
      doNotRepeat: true
    });
    const detail = derive(
      "edit_file",
      `[tool edit_file execution failed: ${envelope}]`,
      { path: "notes.txt" },
      true
    );
    expect(detail).toEqual({ failure: "edit_file failed: old_string not found in notes.txt" });
  });

  it("shows a call the harness did not run by its reason, never the outcome line", () => {
    const answered = derive(
      "workspace_read",
      renderHarnessAnswer({
        status: "not_run",
        code: "repeated_call",
        body: "The same call ran just before; pick another."
      }),
      { path: "garden.md" },
      true
    );
    expect(answered).toEqual({
      failure: "The same call ran just before; pick another."
    });
    const bare = derive(
      "workspace_read",
      renderHarnessAnswer({ status: "not_run", code: "repeated_call" }),
      { path: "garden.md" },
      true
    );
    expect(bare?.failure).toBeUndefined();
  });

  it("drops the outcome line the airlock appends to an error", () => {
    const detail = derive(
      "workspace_read",
      "Error: File not found: plan.md\n\n[TOOL OUTCOME] status=error code=not_found retryable=true",
      { path: "plan.md" },
      true
    );
    expect(detail).toEqual({ failure: "File not found: plan.md" });
  });

  it("shows a thrown plain message without the wrapper", () => {
    const detail = derive(
      "call_mcp_tool",
      "[tool call_mcp_tool execution failed: timed out after 30s]",
      {},
      true
    );
    expect(detail).toEqual({ failure: "timed out after 30s" });
  });
});

describe("images", () => {
  it("collects every image of a multi-image read once, absolute paths first", () => {
    const body = appendToolVisionMarker("Read 2 images", [
      image("/work/garden/plans/bed-a.png"),
      image("/work/garden/plans/bed-b.jpg")
    ]);
    const detail = derive("workspace_read", body, {
      paths: ["plans/bed-a.png", "plans/bed-b.jpg", "notes.md"]
    });
    expect(detail?.images).toEqual([
      "/work/garden/plans/bed-a.png",
      "/work/garden/plans/bed-b.jpg"
    ]);
  });

  it("lists the image files a tool wrote", () => {
    const detail = derive(
      "generate_image",
      JSON.stringify({
        success: true,
        writtenPaths: ["artifacts/mood.png", "artifacts/mood.spec.json"]
      })
    );
    expect(detail?.images).toEqual(["artifacts/mood.png"]);
  });
});

describe("images of a stored result", () => {
  it("lists the pictures a retired tool returned in an images list", () => {
    const detail = derive(
      "image_playground_generate",
      JSON.stringify({ success: true, images: ["/work/lighthouse-1.png", "/work/notes.txt"] })
    );
    expect(detail?.images).toEqual(["/work/lighthouse-1.png"]);
  });
});

describe("the plane", () => {
  const prepared = (name: string, args: Record<string, unknown>) => {
    const raw = JSON.stringify(args);
    return {
      toolCall: { id: "tc_1", type: "function" as const, function: { name, arguments: raw } },
      args,
      requestedArgs: args,
      input: { rawArguments: raw, validationErrors: [], normalizations: [] },
      semanticNormalizations: [] as string[]
    };
  };

  it("derives the default detail beside the summary and keeps it out of model content", () => {
    const body = JSON.stringify({
      success: true,
      action: "navigate",
      url: "https://a.test/",
      title: "A"
    });
    const channel = deriveDefaultDualChannel({ toolName: "browser", body });
    expect(factValues(channel.detail)).toEqual({ URL: "https://a.test/", Title: "A" });
    const finalized = finalizeToolCallThroughAirlock(
      prepared("browser", { action: "navigate" }),
      body,
      {
        rendering: "compact",
        deliverToModel: true
      }
    );
    expect(finalized.detail).toEqual(channel.detail);
    expect(finalized.modelContent).not.toContain("Raised");
    expect(finalized.modelContent).not.toContain("detail");
    expect(finalized.modelContent).not.toContain("mokun-channel");
  });

  it("lets a handler's own detail win and round-trips it through the trailer", () => {
    const own: StepDetail = { output: { preview: "custom", truncated: false } };
    const trailer = attachDualChannelTrailer("body", { detail: own });
    const split = splitDualChannelTrailer(trailer);
    expect(split.body).toBe("body");
    expect(split.channel?.detail).toEqual(own);
    expect(
      deriveDefaultDualChannel({ toolName: "browser", body: "{}", existing: split.channel }).detail
    ).toEqual(own);
  });

  it("drops malformed detail from a trailer", () => {
    const trailer = `body\n\n<!--mokun-channel:x{}-->`;
    expect(splitDualChannelTrailer(trailer).channel).toBeNull();
  });
});

describe("restored sessions and the wire", () => {
  const toolMessage = (overrides: Partial<StoreMessage>): StoreMessage =>
    ({
      id: "t1",
      order: 2,
      role: "tool",
      text: "",
      createdAt: 2,
      toolName: "shell_exec",
      toolCallId: "call_1",
      ...overrides
    }) as StoreMessage;
  const assistant: StoreMessage = {
    id: "a1",
    order: 1,
    role: "assistant",
    text: "",
    createdAt: 1,
    toolCalls: [
      {
        id: "call_1",
        type: "function",
        function: { name: "shell_exec", arguments: '{"command":"npm test"}' }
      }
    ]
  } as StoreMessage;

  it("backfills detail lazily for an old message from its stored body and call arguments", () => {
    const old = toolMessage({
      text: "$ npm test\n3 passed",
      modelText: "3 passed",
      presentation: {
        kind: "tool",
        phase: "completed",
        title: "Ran",
        summary: "Ran npm test",
        icon: "terminal"
      }
    });
    const { messages } = migrateTurnPresentations([assistant, old]);
    const migrated = messages.find((m) => m.id === "t1");
    expect(migrated?.presentation?.detail?.output).toMatchObject({
      preview: "3 passed",
      command: "npm test",
      exitCode: 0
    });
    expect(old.presentation?.detail).toBeUndefined();
  });

  it("leaves a message that has nothing to add as it is", () => {
    const quiet = toolMessage({
      toolName: "workspace_write",
      toolCallId: "call_2",
      text: "wrote a.txt",
      presentation: {
        kind: "tool",
        phase: "completed",
        title: "Edited",
        summary: "a.txt",
        icon: "write",
        countsInDiff: true
      }
    });
    const { messages } = migrateTurnPresentations([quiet]);
    expect(messages[0]).toBe(quiet);
  });

  it("serves the whole output of a cut one through the heavy details", () => {
    const long = Array.from({ length: 300 }, (_, i) => `line ${i}`).join("\n");
    const message = toolMessage({ text: "summary", modelText: long });
    const details = withFullStepDetail({ messageId: "t1", text: long }, [assistant, message]);
    expect(details.output).toBe(long);
    expect(details.failure).toBeUndefined();
  });

  it("keeps detail on the light wire and cuts only an oversized failure", () => {
    const failure = "e".repeat(MAX_STEP_FAILURE_WIRE_CHARS + 500);
    const plane = new TurnFidelityPlane();
    const [light] = plane.projectMessagesLight([
      toolMessage({
        text: "Failed",
        presentation: {
          kind: "tool",
          phase: "failed",
          title: "Ran",
          summary: "x",
          icon: "terminal",
          detail: { failure, output: { preview: "p", truncated: false } }
        }
      })
    ]);
    expect(light?.presentation?.detail?.failure).toHaveLength(MAX_STEP_FAILURE_WIRE_CHARS);
    expect(light?.presentation?.detail).toMatchObject({
      failureTruncated: true,
      output: { preview: "p" }
    });
  });

  it("shows fact labels in the connection's language and keeps checks as data", () => {
    const detail = derive(
      "browser",
      JSON.stringify({ success: true, action: "navigate", url: "https://a.test/", title: "Beete" })
    );
    const message = toolMessage({
      toolName: "browser",
      presentation: {
        kind: "tool",
        phase: "completed",
        title: "t",
        summary: "s",
        icon: "browser",
        detail: detail!
      }
    });
    const [german] = localizeWireMessages([message], "de") as StoreMessage[];
    expect(german?.presentation?.detail?.facts?.map((fact) => fact.label)).toEqual([
      "URL",
      "Titel"
    ]);
    expect(german?.presentation?.detail?.facts?.[1]?.value).toBe("Beete");
    const verify = derive(
      "workspace_browser_verify",
      JSON.stringify({
        success: false,
        url: "u",
        console_errors: ["boom"],
        evaluate_results: [{ success: true, label: "grid" }]
      })
    );
    const row = toolMessage({
      toolName: "workspace_browser_verify",
      presentation: {
        kind: "tool",
        phase: "completed",
        title: "t",
        summary: "s",
        icon: "browser",
        detail: verify!
      }
    });
    const [japanese] = localizeWireMessages([row], "ja") as StoreMessage[];
    expect(japanese?.presentation?.detail?.facts?.map((fact) => fact.label)).toContain(
      "コンソールエラー"
    );
    expect(japanese?.presentation?.detail?.checks).toEqual([{ label: "grid", passed: true }]);
  });
});

describe("plain-text results", () => {
  it("shows a multi-line listing as output", () => {
    const detail = derive("workspace_ls", "beds/\nnotes.md\nseeds.csv");
    expect(detail?.output?.preview).toBe("beds/\nnotes.md\nseeds.csv");
  });

  it("shows nothing for a status line, a key: dump or a TOON table", () => {
    expect(derive("workspace_ls", "Listed 3 entries")).toBeUndefined();
    expect(derive("garden_lookup", "name: tomato\nrows: 3\nnote: ripe")?.output).toBeUndefined();
    expect(
      derive("workspace_search_structural", "matches[2]{file,line}:\n  a.ts,3\n  b.ts,9")
    ).toBeUndefined();
  });
});

describe("deriveStepDetail structured lists", () => {
  it("lists a folder's entries and drops the lone path fact", () => {
    const output = JSON.stringify({
      ok: true,
      kind: "listing",
      path: "src/parts",
      result: {
        entries: [{ name: "wheel.ts", path: "src/parts/wheel.ts" }, { name: "seat.ts" }],
        totalEntries: 2
      }
    });
    const detail = deriveStepDetail({ toolName: "workspace_ls", output, failed: false });
    expect(detail?.facts?.map((fact) => [fact.label, fact.value])).toEqual([["Count", "2"]]);
    expect(detail?.list?.records.map((record) => record.title)).toEqual(["wheel.ts", "seat.ts"]);
  });

  it("shows what git staged and what a document edit changed", () => {
    const staged = JSON.stringify({ success: true, staged: ["a.ts", "b.ts"] });
    expect(
      deriveStepDetail({ toolName: "git", output: staged, failed: false })?.list?.records.map(
        (record) => record.title
      )
    ).toEqual(["a.ts", "b.ts"]);
    const edited = JSON.stringify({
      success: true,
      status: "ok",
      path: "report.docx",
      changes: ["replaced 1× old title"]
    });
    const detail = deriveStepDetail({ toolName: "edit_document", output: edited, failed: false });
    expect(detail?.output?.preview).toBe("replaced 1× old title");
    expect(detail?.facts).toBeUndefined();
  });

  it("gives a result with only a path no body", () => {
    const output = JSON.stringify({ success: true, path: "notes.md", bytes: 12 });
    expect(
      deriveStepDetail({ toolName: "workspace_write", output, failed: false })
    ).toBeUndefined();
  });

  it("keeps a multi-image read to its pictures", () => {
    const output = "=== a.png ===\nAttached a.png\n=== b.png ===\nAttached b.png";
    const detail = deriveStepDetail({
      toolName: "workspace_read",
      output,
      args: { paths: ["a.png", "b.png"] },
      failed: false
    });
    expect(detail).toEqual({ images: ["a.png", "b.png"] });
  });

  it("indents an MCP record", () => {
    const output = JSON.stringify({ site: "example.com", clicks: 4 });
    const detail = deriveStepDetail({ toolName: "mcp_stats_report", output, failed: false });
    expect(detail?.output?.preview).toBe(
      JSON.stringify({ site: "example.com", clicks: 4 }, null, 2)
    );
  });
});

describe("real card shapes", () => {
  it("shows a git status as staged files plus what is changed and new", () => {
    const detail = derive(
      "git",
      JSON.stringify({
        success: true,
        currentBranch: "main",
        staged: ["a.ts"],
        unstaged: ["b.ts", "c.ts"],
        untracked: ["d.ts"]
      })
    );
    expect(detail?.facts?.map((fact) => [fact.label, fact.value])).toEqual([
      ["Branch", "main"],
      ["Unstaged", "b.ts, c.ts"],
      ["Untracked", "d.ts"]
    ]);
    expect(detail?.list?.records.map((record) => record.title)).toEqual(["a.ts"]);
  });

  it("shows a git diff and a commit output as text", () => {
    expect(derive("git", JSON.stringify({ success: true, diff: "-a\n+b" }))?.output?.preview).toBe(
      "-a\n+b"
    );
    expect(
      derive(
        "git",
        JSON.stringify({ success: true, message: "add beds", output: "1 file changed" })
      )?.output?.preview
    ).toBe("1 file changed");
  });

  it("lists the failing checks of a pull request", () => {
    const detail = derive(
      "git",
      JSON.stringify({
        success: true,
        pr: 7,
        url: "https://git.example/pr/7",
        state: "OPEN",
        checks: {
          state: "failing",
          total: 2,
          passed: 1,
          failed: 1,
          pending: 0,
          failing: [{ name: "unit", url: "https://ci.example/run/1" }]
        }
      })
    );
    expect(detail?.facts?.map((fact) => fact.value)).toEqual([
      "https://git.example/pr/7",
      "failing",
      "1"
    ]);
    expect(detail?.list?.records[0]?.title).toBe("unit");
  });

  it("draws a verify run as a checklist and keeps it when the run failed", () => {
    const output = JSON.stringify({
      success: false,
      summary: "1 check failed.",
      executed_count: 2,
      checks: [
        { check: "typecheck", success: true, output: "ok" },
        { check: "lint", success: false, output: "src/a.ts: unused" }
      ]
    });
    const detail = derive("workspace_verify_project", output, undefined, true);
    expect(detail?.checks).toEqual([
      { label: "lint", passed: false, note: "src/a.ts: unused" },
      { label: "typecheck", passed: true, note: "ok" }
    ]);
    expect(detail?.facts?.[0]?.value).toBe("1 check failed.");
  });

  it("shows the plain-text mode of a listing and a symbol read", () => {
    expect(derive("workspace_glob", "a.md\nb.md")?.output?.preview).toBe("a.md\nb.md");
    const body = "=== src/a.ts :: water ===\n4: water() {\n5: }";
    expect(derive("workspace_navigate", body, { mode: "symbol" })?.output?.preview).toBe(body);
  });

  it("lists the references of a navigation", () => {
    const detail = derive(
      "workspace_navigate",
      JSON.stringify({
        success: true,
        reference_count: 2,
        references: [
          { path: "src/a.ts", line: 3 },
          { path: "src/b.ts", line: 9 }
        ]
      })
    );
    expect(detail?.list?.records.map((record) => record.title)).toEqual(["src/a.ts", "src/b.ts"]);
    expect(detail?.facts?.[0]?.value).toBe("2");
  });

  it("covers both QA shapes of validate_artifact", () => {
    const html = derive(
      "validate_artifact",
      JSON.stringify({
        quality: { checks: [{ label: "Viewport", status: "fail", message: "Add a viewport tag." }] }
      })
    );
    const office = derive(
      "validate_artifact",
      JSON.stringify({
        office: {
          findings: [{ severity: "error", code: "empty-slide", message: "Slide 2 is empty." }]
        }
      })
    );
    expect(html?.checks).toEqual([
      { label: "Viewport", passed: false, note: "Add a viewport tag." }
    ]);
    expect(office?.checks).toEqual([
      { label: "empty-slide", passed: false, note: "Slide 2 is empty." }
    ]);
  });

  it("shows what a document edit changed and which ops did not apply", () => {
    const detail = derive(
      "edit_document",
      JSON.stringify({
        success: true,
        status: "partial",
        changes: ["Heading: A → B"],
        failed: [{ index: 1, op: "replace_text", reason: "Text not found." }]
      })
    );
    expect(detail?.list?.records[0]?.title).toBe("Text not found.");
    expect(detail?.output?.preview).toBe("Heading: A → B");
  });

  it("shows the text of the user's terminals as the program output", () => {
    const output = JSON.stringify({
      success: true,
      terminals: [{ taskId: "t1", command: "zsh", text: "$ npm test\n3 passed\n" }]
    });
    expect(derive("read_terminal", output)?.output?.preview).toBe("$ npm test\n3 passed");
  });
});

describe("measured card gaps", () => {
  it("shows the plain text of a stack bootstrap, whose OK lead would read as a key: value line", () => {
    expect(
      derive("workspace_bootstrap_stack", "OK: Vite bootstrapped.")?.facts?.map(
        (fact) => fact.value
      )
    ).toEqual(["Vite bootstrapped."]);
    expect(
      derive(
        "workspace_bootstrap_stack",
        "OK: Vite bootstrapped.\nadded 42 packages\nfound 0 vulnerabilities"
      )?.output?.preview
    ).toBe("Vite bootstrapped.\nadded 42 packages\nfound 0 vulnerabilities");
  });

  it("says why a docs search found nothing", () => {
    const detail = derive(
      "search_docs",
      JSON.stringify({
        success: true,
        query: "raised bed drainage",
        results: [],
        message: "No matching sections in the locally synced docs."
      })
    );
    expect(detail?.facts?.map((fact) => [fact.label, fact.value])).toEqual([
      ["Note", "No matching sections in the locally synced docs."]
    ]);
    expect(detail?.list).toBeUndefined();
  });
});
