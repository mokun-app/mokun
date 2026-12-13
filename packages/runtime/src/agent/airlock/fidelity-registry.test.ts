import { describe, expect, it } from "vitest";

import { adaptLegacyToolOutcome, summarizeStructuredFailure } from "./compatibility-shim.js";
import { measureToolFidelity } from "./fidelity-registry.js";

describe("Airlock L1 — no silent narrowing", () => {
  it("never emits ok when requested document units exceed delivered units", () => {
    const outcome = adaptLegacyToolOutcome(
      "create_document",
      { format: "docx", blocks: [{ table: { columns: [], rows: [] } }] },
      JSON.stringify({ success: true, warning: "1 table(s) could not be parsed and were OMITTED" }),
      []
    );
    expect(outcome.status).toBe("ok_partial");
    if (outcome.status === "ok_partial") {
      expect(outcome.fidelity.requested.tables).toBe(1);
      expect(outcome.fidelity.delivered.tables).toBe(0);
      expect(outcome.fidelity.dropped).toHaveLength(1);
    }
  });

  it("names every distinct block drop reason with its indexes, not only the first", () => {
    const heading =
      'heading without text (sent level, id, table) — send {type:"heading", text:"…", level:1}';
    const outcome = adaptLegacyToolOutcome(
      "create_document",
      { format: "docx", blocks: [{}, {}, {}, {}] },
      JSON.stringify({
        success: true,
        dropped: [
          { index: 0, kind: "block", reason: heading },
          { index: 2, kind: "block", reason: heading },
          { index: 3, kind: "block", reason: "image needs src" }
        ],
        _fidelity: { requested: { blocks: 4, tables: 0 }, delivered: { blocks: 1, tables: 0 } }
      }),
      []
    );
    expect(outcome.status).toBe("ok_partial");
    if (outcome.status === "ok_partial") {
      expect(outcome.fidelity.dropped).toEqual([
        {
          what: "3 blocks",
          why: `${heading} [0, 2]; image needs src [3]`,
          remedy:
            "re-send the listed items fixed as each reason says (mode patch/append, or a follow-up edit of the same file)"
        }
      ]);
    }
  });

  it("keeps slice-prose protection when replanning through the unified workplan tool", () => {
    const outcome = adaptLegacyToolOutcome(
      "workplan",
      { action: "insert_slice", slice: { id: "s", title: "Auth", allowed_patterns: "prose" } },
      JSON.stringify({ ok: true, warnings: ["allowedPatterns must be workspace-relative globs"] }),
      []
    );
    expect(outcome.status).toBe("ok_partial");
    if (outcome.status === "ok_partial") {
      expect(outcome.fidelity.dropped.some((d) => d.what === "slice pattern")).toBe(true);
    }
  });

  it("reports every lossy semantic normalization", () => {
    const outcome = adaptLegacyToolOutcome(
      "project_map",
      { action: "forbid", paths: ["a.ts", "b.ts"] },
      JSON.stringify({ ok: true, updated: ["a.ts", "b.ts"] }),
      ["mangled_key:/paths"]
    );
    expect(outcome.status).toBe("ok_partial");
    if (outcome.status === "ok_partial") {
      expect(outcome.fidelity.normalizations).toContain("mangled_key:/paths");
    }
  });

  it("keeps a call whole when its normalizations only changed the shape", () => {
    const args = { format: "docx", blocks: [{ table: { columns: ["Kennzahl"], rows: [["12"]] } }] };
    const body = JSON.stringify({ success: true, path: "artifacts/documents/q3.docx" });
    expect(
      adaptLegacyToolOutcome("create_document", args, body, [
        "column_object_to_label",
        "row_object_to_cells"
      ]).status
    ).toBe("ok");
    expect(
      adaptLegacyToolOutcome("create_document", args, body, [
        "column_object_to_label",
        "mangled_key:/code"
      ]).status
    ).toBe("ok_partial");
  });

  it("surfaces all-or-nothing replace batch outcomes as edit fidelity", () => {
    const outcome = adaptLegacyToolOutcome(
      "workspace_replace",
      {
        path: "index.html",
        edits: [
          { old_string: "a", new_string: "b" },
          { old_string: "c", new_string: "d" }
        ]
      },
      JSON.stringify({
        success: true,
        path: "index.html",
        edits_requested: 2,
        edits_applied: 2,
        additions: 2,
        deletions: 2
      }),
      []
    );
    // Full delivery — no ok_partial when requested === delivered and no normalizations.
    expect(outcome.status).toBe("ok");
  });

  it("measures the structured result, not the advisory suffix a write appends", () => {
    const result = JSON.stringify({
      success: true,
      path: "client/App.tsx",
      edits_requested: 4,
      edits_applied: 4
    });
    const suffix =
      '\n\n[DIAGNOSTICS] client/App.tsx has errors after this edit:\n{ "braces": "in prose" }\nFix these now.';
    const args = {
      path: "client/App.tsx",
      edits: [1, 2, 3, 4].map(() => ({ old_string: "a", new_string: "b" }))
    };
    const bare = adaptLegacyToolOutcome("workspace_replace", args, result, []);
    const suffixed = adaptLegacyToolOutcome("workspace_replace", args, result + suffix, []);
    expect(bare.status).toBe("ok");
    expect(suffixed.status).toBe("ok");
    if (suffixed.status === "ok") {
      expect(suffixed.value).toMatchObject({ edits_applied: 4 });
    }
  });

  it("measures zero-applied replace batches as narrowed edits", () => {
    const fidelity = measureToolFidelity(
      "workspace_replace",
      { path: "index.html", edits: [{ old_string: "a", new_string: "b" }] },
      { edits_requested: 1, edits_applied: 0, failed_index: 0 },
      []
    );
    expect(fidelity).toBeDefined();
    expect(fidelity?.requested.edits).toBe(1);
    expect(fidelity?.delivered.edits).toBe(0);
    expect(fidelity?.dropped[0]?.remedy).toMatch(/suggested_old_string|workspace_read/);
  });

  it("measures a prefix-commit replace batch as narrowed edits", () => {
    const fidelity = measureToolFidelity(
      "workspace_replace",
      {
        path: "index.html",
        edits: [
          { old_string: "a", new_string: "b" },
          { old_string: "c", new_string: "d" }
        ]
      },
      { edits_requested: 2, edits_applied: 1, failed_index: 1, partial: true },
      []
    );
    expect(fidelity).toBeDefined();
    expect(fidelity?.requested.edits).toBe(2);
    expect(fidelity?.delivered.edits).toBe(1);
    expect(fidelity?.dropped[0]?.why).toMatch(/already landed/);
    expect(fidelity?.dropped[0]?.remedy).toMatch(/retry only the failed index/);
  });

  it("an applied edit matched through a tolerant strategy is a clean success", () => {
    const outcome = adaptLegacyToolOutcome(
      "workspace_replace",
      { path: "a.ts", old_string: "x", new_string: "y" },
      JSON.stringify({
        success: true,
        path: "a.ts",
        edits_requested: 1,
        edits_applied: 1,
        strategy: "eol+line-trim",
        additions: 1,
        deletions: 1
      }),
      []
    );
    expect(outcome.status).toBe("ok");
  });

  it("reports web_fetch URLs past the per-call cap instead of dropping them silently", () => {
    const urls = Array.from({ length: 6 }, (_, index) => `https://site.example/${index}`);
    const outcome = adaptLegacyToolOutcome(
      "web_fetch",
      { urls, goal: "facts" },
      "=== https://site.example/0 ===\nfacts",
      []
    );
    expect(outcome.status).toBe("ok_partial");
    if (outcome.status === "ok_partial") {
      expect(outcome.fidelity.requested.urls).toBe(6);
      expect(outcome.fidelity.delivered.urls).toBe(4);
      expect(outcome.fidelity.dropped[0]?.what).toBe("2 url(s)");
    }
    expect(
      adaptLegacyToolOutcome("web_fetch", { urls: urls.slice(0, 4) }, "facts", []).status
    ).toBe("ok");
  });

  it("ignores simple strategy for replace normalizations", () => {
    const outcome = adaptLegacyToolOutcome(
      "workspace_replace",
      { path: "a.ts", old_string: "x", new_string: "y" },
      JSON.stringify({
        success: true,
        path: "a.ts",
        edits_requested: 1,
        edits_applied: 1,
        strategy: "simple",
        additions: 1,
        deletions: 1
      }),
      []
    );
    expect(outcome.status).toBe("ok");
  });
});

describe("Airlock structured failure envelopes", () => {
  it("surfaces error findings instead of truncating warning-heavy JSON", () => {
    const warnings = Array.from({ length: 20 }, (_, i) => ({
      severity: "warning",
      rule: "unsafe-html-injection",
      message: `Direct HTML injection ${i}`,
      file: "js/core/Game.js",
      line: 200 + i
    }));
    const raw = JSON.stringify({
      success: false,
      error_count: 1,
      warning_count: 20,
      summary: "Quality scan failed: 1 error(s), 20 warning(s). Fix errors before declaring done.",
      findings: [
        ...warnings,
        {
          severity: "error",
          rule: "god-file",
          message: "File has 920 lines — likely too large for a single module.",
          file: "js/utils/AssetGenerator.js"
        }
      ]
    });

    const outcome = adaptLegacyToolOutcome("workspace_quality_scan", {}, raw, []);
    expect(outcome.status).toBe("error");
    if (outcome.status === "error") {
      expect(outcome.error.message).toContain("AssetGenerator.js");
      expect(outcome.error.message).toContain("[error]");
      expect(outcome.error.message.indexOf("[error]")).toBeLessThan(
        outcome.error.message.indexOf("[warning]")
      );
    }
  });

  it("summarizeStructuredFailure keeps failed check output when findings are absent", () => {
    const message = summarizeStructuredFailure(
      {
        success: false,
        summary: "Project verification failed: quality-scan.",
        checks: [
          {
            check: "quality-scan",
            success: false,
            output:
              "Quality scan failed: 1 error(s).\n[error] god-file (js/utils/AssetGenerator.js): File has 920 lines."
          }
        ]
      },
      "{}"
    );
    expect(message).toContain("quality-scan");
    expect(message).toContain("AssetGenerator.js");
  });
});
