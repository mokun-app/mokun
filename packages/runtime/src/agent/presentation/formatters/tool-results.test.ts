import { describe, expect, it } from "vitest";

import { DISPLAY_LOCALES } from "../../../utils/display-locale.js";
import { renderStepPhrase } from "../../../display-catalog/step-phrases.js";
import { formatToolResult, formatToolResultBody } from "./tool-results.js";

describe("formatToolResult browser verification", () => {
  it("retains the failed browser action instead of truncating leading JSON", () => {
    const formatted = formatToolResult({
      toolName: "workspace_browser_verify",
      rawOutput: JSON.stringify({
        success: false,
        summary: "Browser verify failed (index.html): One or more keyboard actions failed.",
        evaluate_results: [
          { success: false, label: "right increases player x", expression: "player.x > startX" }
        ],
        click_results: [],
        keyboard_results: [{ success: false, key: "ArrowRight", description: "move right" }],
        console_errors: []
      })
    });

    expect(formatted).toContain("Failed: Browser verify failed");
    expect(formatted).toContain("right increases player x");
    expect(formatted).toContain("keyboard move right");
    expect(formatted).not.toContain("[truncated]");
  });

  it("does not emit OK chrome when success is true but console errors are present", () => {
    const formatted = formatToolResult({
      toolName: "workspace_browser_verify",
      rawOutput: JSON.stringify({
        success: true,
        summary: "Browser verify passed",
        console_errors: ["Unexpected token '}'"],
        evaluate_results: [],
        click_results: [],
        keyboard_results: []
      })
    });
    expect(formatted).toMatch(/^Failed:/);
    expect(formatted).not.toMatch(/^OK:/);
    expect(formatted).toContain("console Unexpected token");
  });

  it("formats verify envelopes that carry a vision/screenshot trailer", () => {
    const envelope = JSON.stringify({
      success: false,
      summary: "Browser verify failed — ROOT CAUSE: 7 arguments required, but only 4 present.",
      console_errors: ["Failed to execute 'ellipse'"],
      evaluate_results: [],
      click_results: [],
      keyboard_results: []
    });
    const formatted = formatToolResult({
      toolName: "workspace_browser_verify",
      rawOutput:
        `${envelope}\n\n[Verify screenshot attached for vision: /tmp/verify.png]\n` +
        `[MOKUN_TOOL_VISION:[{"id":"a","path":"/tmp/verify.png","width":1280,"height":800}]]`
    });
    expect(formatted).toContain("Failed: Browser verify failed");
    expect(formatted).not.toContain("[truncated]");
  });

  it("surfaces next_step and auto-merge transparency for the model/UI", () => {
    const formatted = formatToolResult({
      toolName: "workspace_browser_verify",
      rawOutput: JSON.stringify({
        success: false,
        summary: "Browser verify failed.",
        next_step: "⚠ FIXATION: stop editing product code for the verifier.",
        auto_merged: true,
        auto_merged_asserts: [{ phase: "load", label: "visible text" }],
        evaluate_results: [{ success: false, label: "visible text", expression: "false" }],
        click_results: [],
        keyboard_results: [],
        console_errors: []
      })
    });
    expect(formatted).toContain("FIXATION");
    expect(formatted).toContain("Auto-merged");
    expect(formatted).toContain("visible text");
  });

  it("formats vision auto-attach without emoji glyphs", () => {
    const formatted = formatToolResult({
      toolName: "workspace_read",
      rawOutput:
        "[Image attached for vision: .mokun/verify-screenshots/shot.png]\n800x600 image/png",
      args: { path: ".mokun/verify-screenshots/shot.png" }
    });
    expect(formatted).toBe("Viewed .mokun/verify-screenshots/shot.png");
    expect(formatted).not.toMatch(/🖼|📁|🔍|⏳/);
  });

  it("summarizes a multi-image read as a count and drops every vision marker", () => {
    const marker = (id: string, p: string) =>
      `\n\n[MOKUN_TOOL_VISION:[{"id":"${id}","path":"${p}","width":10,"height":10}]]`;
    const formatted = formatToolResult({
      toolName: "workspace_read",
      rawOutput: [
        `=== a.png ===\n[Image attached for vision: a.png]${marker("a", "/w/a.png")}`,
        `=== b.png ===\n[Image attached for vision: b.png]${marker("b", "/w/b.png")}`
      ].join("\n\n"),
      args: { paths: ["a.png", "b.png"] }
    });
    expect(formatted).toBe("Viewed 2 images");
  });

  it("strips Word§ anchors from workspace_read GUI previews", () => {
    const formatted = formatToolResult({
      toolName: "workspace_read",
      rawOutput: [
        "[hash-line] Word§ prefixes are Mokun edit markers, not file bytes.",
        "1: Word§body { color: red; }",
        "2: Word§html { margin: 0; }",
        "",
        "(End of file - total 2 lines)"
      ].join("\n"),
      args: { path: "css/style.css" }
    });
    expect(formatted).toContain("→ Read css/style.css");
    expect(formatted).toContain("1: body { color: red; }");
    expect(formatted).not.toContain("Word§");
  });

  it("formats workspace_ls / search / wait without emoji glyphs", () => {
    expect(
      formatToolResult({
        toolName: "workspace_ls",
        rawOutput: ".\nsrc\nREADME.md"
      })
    ).toBe("Listed . (2 entries)");

    expect(
      formatToolResult({
        toolName: "workspace_search",
        rawOutput: "a.ts:1: foo\nb.ts:2: bar"
      })
    ).toBe("2 matches");

    expect(
      formatToolResult({
        toolName: "workspace_search",
        rawOutput: ["a.ts:10:hit", "a.ts-9-context", "a.ts-11-context", "--", "b.ts:3:hit2"].join(
          "\n"
        )
      })
    ).toBe("2 matches");

    expect(
      formatToolResult({
        toolName: "shell_wait",
        rawOutput: JSON.stringify({
          success: true,
          task_id: "task_1",
          status: "running",
          output_tail: ""
        })
      })
    ).toBe("Waiting task_1 [running]");
  });

  it("renders a successful readiness wait as ready, not as an unknown task status", () => {
    const raw = JSON.stringify({
      success: true,
      ready: true,
      timedOut: false,
      waitedMs: 412,
      detail: "port 3080 accepted a connection",
      task_id: "shell_0f0f5b1c"
    });
    for (const toolName of ["shell_wait", "shell_task"]) {
      const formatted = formatToolResult({
        toolName,
        rawOutput: raw,
        args: { action: "wait", wait_for: "port", port: 3080, task_id: "shell_0f0f5b1c" }
      });
      expect(formatted).toBe("Ready shell_0f0f5b1c — port 3080 accepted a connection");
      expect(formatted).not.toContain("unknown");
    }
  });

  it("shows the readiness timeout detail instead of a generic failure", () => {
    const formatted = formatToolResult({
      toolName: "shell_task",
      rawOutput: JSON.stringify({
        success: false,
        ready: false,
        timedOut: true,
        waitedMs: 90053,
        detail: "port 3080 did not accept a connection within 90000ms",
        task_id: "shell_0f0f5b1c"
      })
    });
    expect(formatted).toContain("port 3080 did not accept a connection within 90000ms");
    // The Failed: chrome is what the outcome classifier keys on.
    expect(formatted).toContain("Failed:");
  });
});

describe("formatToolResult quality / verify", () => {
  it("surfaces error findings instead of truncating mid-JSON", () => {
    const findings = [
      ...Array.from({ length: 10 }, (_, i) => ({
        severity: "warning",
        rule: "unsafe-html-injection",
        message: `xss ${i}`,
        file: "js/core/Game.js",
        line: 100 + i
      })),
      {
        severity: "error",
        rule: "god-file",
        message: "File has 920 lines — likely too large for a single module.",
        file: "js/utils/AssetGenerator.js"
      }
    ];
    const formatted = formatToolResult({
      toolName: "workspace_quality_scan",
      rawOutput: JSON.stringify({
        success: false,
        error_count: 1,
        warning_count: 10,
        summary:
          "Quality scan failed: 1 error(s), 10 warning(s). Fix errors before declaring done.",
        findings
      })
    });

    expect(formatted).toContain("Failed:");
    expect(formatted).toContain("[error]");
    expect(formatted).toContain("AssetGenerator.js");
    expect(formatted).not.toContain("… [truncated]");
  });

  it("keeps quality-scan error lines in verify project summaries", () => {
    const formatted = formatToolResult({
      toolName: "workspace_verify_project",
      rawOutput: JSON.stringify({
        success: false,
        summary: "Project verification failed: quality-scan.",
        failed_checks: ["quality-scan"],
        checks: [
          {
            check: "quality-scan",
            success: false,
            output: [
              "Quality scan failed: 1 error(s), 2 warning(s). Fix errors before declaring done.",
              "[error] god-file (js/utils/AssetGenerator.js): File has 920 lines — likely too large for a single module.",
              "[warning] god-file (js/core/Game.js): File has 636 lines — likely too large for a single module."
            ].join("\n")
          }
        ]
      })
    });

    expect(formatted).toContain("Failed:");
    expect(formatted).toContain("AssetGenerator.js");
    expect(formatted).toContain("[error]");
  });

  it("formats structured replace diagnostics with one next action", () => {
    const formatted = formatToolResult({
      toolName: "workspace_replace",
      rawOutput:
        '[tool workspace_replace execution failed: {"kind":"diagnostic","class":"match_miss","severity":"error","message":"workspace_replace failed: old_string not found in src/app.ts","nextAction":"paste_suggested_old_string","evidence":{"suggested_old_string":"const x = 1;"},"doNotRepeat":true}]'
    });
    expect(formatted).toContain("Failed:");
    expect(formatted).toContain("workspace_replace failed");
    expect(formatted).toContain("paste_suggested_old_string");
  });

  it("formats batch replace success envelopes that use files[] instead of path", () => {
    const formatted = formatToolResult({
      toolName: "workspace_replace",
      rawOutput: JSON.stringify({
        success: true,
        files: [{ path: "app.js", additions: 12, deletions: 3 }],
        edits_requested: 5,
        edits_applied: 5
      })
    });
    expect(formatted).toContain("Edited app.js");
    expect(formatted).not.toContain("Failed:");
  });

  it("formats post-write follow-up diagnostics without mixed success/failure prose", () => {
    const formatted = formatToolResult({
      toolName: "workspace_replace",
      rawOutput: JSON.stringify({
        success: true,
        path: "src/app.ts",
        additions: 3,
        deletions: 1,
        follow_up_diagnostics: [
          {
            class: "post_write_diagnostics",
            severity: "warning",
            path: "src/app.ts",
            message: "src/app.ts failed eslint: no-unused-vars",
            nextAction: "fix_post_write_errors"
          }
        ]
      })
    });
    expect(formatted).toContain("Follow-up required");
    expect(formatted).toContain("fix_post_write_errors");
    expect(formatted).not.toContain("[LINT]");
  });
});

describe("formatToolResult web_search", () => {
  it("does not mark successful result rows as failures when snippets contain 'error'", () => {
    const rows = JSON.stringify([
      {
        title: "Prisma 7 breaking changes",
        url: "https://example.com",
        snippet: "error: The datasource property url is no longer supported"
      }
    ]);
    const formatted = formatToolResult({
      toolName: "web_search",
      rawOutput: rows
    });
    expect(formatted).toMatch(/^OK:/);
    expect(formatted).toContain("1 result");
    expect(formatted).not.toMatch(/^Failed:/);
  });

  it("formats fanout sections with hits as success", () => {
    const fanout =
      '=== Results for query 1: "prisma 7" ===\n' +
      JSON.stringify([{ title: "a", url: "http://a", snippet: "error: foo" }]);
    const formatted = formatToolResult({
      toolName: "web_search",
      rawOutput: fanout
    });
    expect(formatted).toMatch(/^OK:/);
    expect(formatted).toContain("1 result");
  });

  it("keeps structured search failures as errors", () => {
    const formatted = formatToolResult({
      toolName: "web_search",
      rawOutput: JSON.stringify({ success: false, error: "Web search failed: boom" })
    });
    expect(formatted).toContain("Failed:");
    expect(formatted).toContain("boom");
  });
});

describe("formatToolResult policy blocks", () => {
  it("does not format [BLOCKED] workspace_read as a successful tiny read", () => {
    const blocked =
      "[BLOCKED: high-rung discovery required] call search_project_knowledge before more reads";
    const formatted = formatToolResult({
      toolName: "workspace_read",
      rawOutput: blocked,
      args: { path: "src/app/page.tsx" }
    });
    expect(formatted).toMatch(/^\[BLOCKED:/);
    expect(formatted).toContain("high-rung");
    expect(formatted).not.toContain("→ Read");
    expect(formatted).not.toMatch(/\d+B\)/);
  });

  it("does not format [BLOCKED] workspace_ls as a listing", () => {
    const formatted = formatToolResult({
      toolName: "workspace_ls",
      rawOutput: "[BLOCKED: Repeated workspace_ls on `.` (3×). Use workspace_read.]"
    });
    expect(formatted).toMatch(/^\[BLOCKED:/);
    expect(formatted).not.toContain("Listed");
  });
});

const J = JSON.stringify;

/** Invented results across the formatter families: the English body, byte for byte. */
const ENGLISH_BODIES: Array<{
  toolName: string;
  rawOutput: string;
  args?: Record<string, unknown>;
  body: string;
}> = [
  {
    toolName: "list_sessions",
    rawOutput: J({
      success: true,
      sessions: [
        { title: "Garden plan", status: "running", live: true, lastRequest: "Add a tomato bed" },
        { title: "Shed notes", status: "idle", live: false }
      ]
    }),
    body: "2 sessions\n- Garden plan · running\n  Latest request: Add a tomato bed\n- Shed notes · idle, saved"
  },
  {
    toolName: "send_session_message",
    rawOutput: J({ success: true, title: "Garden plan", delivery: "started" }),
    body: "Sent to \u201cGarden plan\u201d. It started working on it; a reply, if any, arrives here as a message."
  },
  {
    toolName: "send_session_message",
    rawOutput: J({ success: false, error: "Not allowed" }),
    body: "Failed: Not allowed"
  },
  {
    toolName: "shell_exec",
    rawOutput: Array.from({ length: 22 }, (_, i) => `row ${i}`).join("\n"),
    args: { command: "seq 22" },
    body: `$ seq 22\n${Array.from({ length: 20 }, (_, i) => `row ${i}`).join("\n")}\n... (2 more lines)`
  },
  {
    toolName: "shell_exec",
    rawOutput: "",
    args: { command: "true" },
    body: "$ true\n(no output)"
  },
  {
    toolName: "shell_stdin",
    rawOutput: J({ success: true, task_id: "job-7", bytes_written: 1, closed_stdin: true }),
    body: "\u21aa sent 1 byte to job-7 and closed stdin"
  },
  {
    toolName: "git",
    args: { action: "status" },
    rawOutput: J({ success: true, currentBranch: "feature", staged: ["a"], unstaged: ["b", "c"] }),
    body: "[\u2713] feature \u2014 1 staged, 2 unstaged"
  },
  {
    toolName: "git",
    args: { action: "log" },
    rawOutput: J({
      success: true,
      entries: Array.from({ length: 7 }, (_, i) => ({ message: `change ${i}` })),
      messageStyleHint: "imperative"
    }),
    body: "[\u2713] Last 7 commits:\n  change 0\n  change 1\n  change 2\n  change 3\n  change 4\n  ... and 2 more\n  Style: imperative"
  },
  {
    toolName: "workspace_read",
    rawOutput: "1: alpha\n2: beta\n(End of file - total 2 lines)",
    args: { path: "notes/plan.md" },
    body: "\u2192 Read notes/plan.md (lines 1-2 of 2, 46B)\n1: alpha\n2: beta"
  },
  {
    toolName: "workspace_replace",
    rawOutput: J({ success: true, files: [{ path: "a" }, { path: "b" }], edits_applied: 3 }),
    body: "\u2713 Edited 2 files \u00b7 3 edits"
  },
  {
    toolName: "workspace_glob",
    rawOutput: "docs/a.md\ndocs/b.md",
    body: "2 matches"
  },
  {
    toolName: "workspace_ls",
    rawOutput: "docs/a.md\ndocs/b.md",
    args: { pattern: "docs/**/*.md" },
    body: "2 matches"
  },
  {
    toolName: "web_search",
    rawOutput: J([{ title: "Tomato care" }]),
    body: "OK: Web search \u2014 1 result"
  },
  {
    toolName: "create_artifact",
    rawOutput: J({
      success: true,
      path: "artifacts/yield.html",
      quality: { score: 88, checks: [{ status: "warn" }, { status: "warn" }, { status: "fail" }] }
    }),
    body: "OK: File QA 88/100 \u00b7 1 failed \u00b7 2 warnings \u2192 artifacts/yield.html"
  },
  {
    toolName: "workspace_verify_project",
    rawOutput: J({
      success: false,
      summary: "1 check failed",
      checks: [{ check: "lint", success: false, output: "2 problems found" }]
    }),
    body: "Failed: 1 check failed\nlint: 2 problems found"
  }
];

describe("formatToolResult result-body phrases", () => {
  it("keeps the English body of every family byte for byte", () => {
    for (const { toolName, rawOutput, args, body } of ENGLISH_BODIES) {
      expect(formatToolResult({ toolName, rawOutput, args }), toolName).toBe(body);
      expect(formatToolResultBody({ toolName, rawOutput, args }).text, toolName).toBe(body);
    }
  });

  it("carries the phrase behind a body that holds Mokun prose, in every catalog language", () => {
    for (const { toolName, rawOutput, args } of ENGLISH_BODIES) {
      const { phrase } = formatToolResultBody({ toolName, rawOutput, args });
      expect(phrase, toolName).toBeDefined();
      for (const locale of DISPLAY_LOCALES) {
        const text = renderStepPhrase(locale, phrase);
        expect(text?.trim(), `${locale} ${toolName}`).toBeTruthy();
        expect(text, `${locale} ${toolName}`).not.toContain("undefined");
      }
    }
  });

  it("keeps tool data out of the catalog: data bodies carry no phrase", () => {
    const dump = formatToolResultBody({
      toolName: "garden_lookup",
      rawOutput: J({ success: true, plot: "north bed", plants: ["tomato", "basil"] })
    });
    expect(dump.text).toContain("plot: north bed");
    expect(dump.phrase).toBeUndefined();
    const prose = formatToolResultBody({
      toolName: "garden_lookup",
      rawOutput: "Compost is ready."
    });
    expect(prose).toEqual({ text: "Compost is ready." });
  });

  it("leaves provider and tool error text as data inside the localized lead", () => {
    const { phrase } = formatToolResultBody({
      toolName: "send_session_message",
      rawOutput: J({ success: false, error: "Das Ziel antwortet nicht" })
    });
    expect(phrase).toEqual({
      key: "result.chrome.failure",
      args: { body: "Das Ziel antwortet nicht" }
    });
  });

  it("shows the output as it is when a phrase cannot be filled from unexpected data", () => {
    const odd = J({
      success: false,
      summary: "bad",
      evaluate_results: [{ success: false, label: {} }]
    });
    const { text, phrase } = formatToolResultBody({
      toolName: "workspace_browser_verify",
      rawOutput: odd
    });
    expect(text).toBe(odd);
    expect(phrase).toBeUndefined();
  });

  it("cuts a long composite body to its budget in every language", () => {
    const { phrase, text } = formatToolResultBody({
      toolName: "workspace_web_smoke",
      rawOutput: J({ success: false, summary: "s".repeat(2_000) })
    });
    expect(text.length).toBeLessThan(900);
    expect(text.endsWith("[truncated]")).toBe(true);
    for (const locale of DISPLAY_LOCALES) {
      expect(renderStepPhrase(locale, phrase)?.length, locale).toBeLessThan(900);
    }
  });
});
