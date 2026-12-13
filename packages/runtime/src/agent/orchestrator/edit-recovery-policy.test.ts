import { describe, expect, it } from "vitest";
import {
  clearEditRecoveryForPath,
  createEditRecoveryState,
  isMatchMissStreakActive,
  MAX_CONSECUTIVE_MATCH_MISS,
  recordMatchMissFailure,
  resolveEditRecoveryLimits,
  CAPABLE_MATCH_MISS_STREAK,
  detectPrecisionEditFailure,
  recordPrecisionEditFailure
} from "./edit-recovery-policy.js";
import { parseWriteToolPaths } from "./tool-call-parsing.js";
import type { LoopTurnContext } from "./loop-turn-context.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { formatToolDiagnosticEnvelope } from "../tool-diagnostic-envelope.js";
import { applyEditFailureTracking } from "./tool-call-post-effects-edit-recovery.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import { buildMatchMissStreakRecoveryMode } from "./recovery-mode.js";

function fakeLoopCtx(extra: Record<string, unknown> = {}): LoopTurnContext {
  return {
    editRecovery: createEditRecoveryState(),
    armRecoveryMode: (mode: { kind: string }) => ({
      outcome: "armed" as const,
      reason: "test",
      servingClass: "local_fragile" as const,
      kind: mode.kind,
      mode
    }),
    ...extra
  } as unknown as LoopTurnContext;
}

function tc(id: string, name: string, args: Record<string, unknown>): ProviderToolCall {
  return {
    id,
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  };
}

function matchMissContent(suggested?: string): string {
  return `[✗] workspace_replace failed: ${formatToolDiagnosticEnvelope({
    kind: "diagnostic",
    class: "match_miss",
    severity: "error",
    message: "workspace_replace failed: old_string not found in index.html",
    nextAction: suggested ? "paste_suggested_old_string" : "targeted_workspace_read",
    evidence: {
      path: "index.html",
      diagnosis: "old_string not found",
      preview: "1| <!-- Log -->",
      ...(suggested ? { suggested_old_string: suggested } : {})
    },
    doNotRepeat: true
  })}]`;
}

describe("edit-recovery-policy", () => {
  it("arms the match_miss streak after consecutive misses", () => {
    const state = createEditRecoveryState();
    const suggested = '  <div class="card-title">Activity Log</div>';
    const miss = { nextAction: "paste_suggested_old_string", suggestedOldString: suggested };
    recordMatchMissFailure(state, "index.html", miss);
    expect(isMatchMissStreakActive(state, "index.html")).toBe(false);
    recordMatchMissFailure(state, "index.html", miss);
    expect(isMatchMissStreakActive(state, "index.html")).toBe(true);
    expect(MAX_CONSECUTIVE_MATCH_MISS).toBe(2);
  });

  it("clears match_miss streak state on successful write (G12)", () => {
    const state = createEditRecoveryState();
    recordMatchMissFailure(state, "index.html", { nextAction: "targeted_workspace_read" });
    recordMatchMissFailure(state, "index.html", { nextAction: "targeted_workspace_read" });
    clearEditRecoveryForPath(state, "index.html");
    expect(isMatchMissStreakActive(state, "index.html")).toBe(false);
  });

  it("arms diagnostic-regression rollback only for local_fragile (D2)", () => {
    expect(resolveEditRecoveryLimits("local_fragile").rollbackOnDiagnosticRegression).toBe(true);
    expect(resolveEditRecoveryLimits("local_capable").rollbackOnDiagnosticRegression).toBe(false);
    expect(resolveEditRecoveryLimits("hosted").rollbackOnDiagnosticRegression).toBe(false);
  });

  it("raises the match_miss threshold for capable serving", () => {
    const state = createEditRecoveryState();
    expect(resolveEditRecoveryLimits("hosted").matchMissStreak).toBe(CAPABLE_MATCH_MISS_STREAK);
    expect(isMatchMissStreakActive(state, "a.ts", "hosted")).toBe(false);
    for (let i = 0; i < CAPABLE_MATCH_MISS_STREAK; i++) {
      recordMatchMissFailure(state, "a.ts", { nextAction: "paste_suggested_old_string" });
    }
    expect(isMatchMissStreakActive(state, "a.ts", "hosted")).toBe(true);
  });

  it("does not send HTML/CSS to the symbol lane (C1)", () => {
    const html = buildMatchMissStreakRecoveryMode("firma.html");
    expect(html.suggestedTools).toEqual(["workspace_read", "workspace_replace"]);
    expect(html.suggestedTools).not.toContain("workspace_create");
    expect(html.suggestedTools).not.toContain("workspace_append");

    const css = buildMatchMissStreakRecoveryMode("css/style.css");
    expect(css.suggestedTools).not.toContain("workspace_replace_symbol");
    expect(css.requiredNextAction).toBe("rewrite_existing_file");
  });

  it("records path failures and detects replace failures in one plane", () => {
    const state = createEditRecoveryState();
    expect(recordPrecisionEditFailure(state, "workspace_replace", "src/a.ts")).toBe(1);
    expect(recordPrecisionEditFailure(state, "workspace_replace", "src/a.ts")).toBe(2);
    expect(state.pathFailureCounts.get("src/a.ts")).toBe(2);
    expect(
      detectPrecisionEditFailure(
        "workspace_replace",
        `[tool workspace_replace execution failed: ${formatToolDiagnosticEnvelope({
          kind: "diagnostic",
          class: "match_miss",
          severity: "error",
          message: "old_string not found",
          nextAction: "targeted_workspace_read"
        })}]`
      )
    ).toBe(true);
    expect(detectPrecisionEditFailure("workspace_read", "line 1 content")).toBe(false);
    expect(
      detectPrecisionEditFailure(
        "workspace_replace",
        "prose dump mentioning old_string not found without envelope"
      )
    ).toBe(false);
  });
});

describe("parseWriteToolPaths", () => {
  it("does not keep a second write-shape table for unknown tools", () => {
    const paths = parseWriteToolPaths(
      "",
      JSON.stringify({ replacements: [{ path: "src/a.ts", symbol: "Foo", text: "x" }] })
    );
    expect(paths).toEqual([]);
  });

  it("extracts replacements[] through TOOL_EFFECTS for rename/replace-symbol", () => {
    const paths = parseWriteToolPaths(
      "workspace_replace_symbol",
      JSON.stringify({ replacements: [{ path: "src/a.ts", symbol: "Foo", text: "x" }] })
    );
    expect(paths).toEqual(["src/a.ts"]);
  });

  it("extracts paths from files[] for anchored edits", () => {
    const paths = parseWriteToolPaths(
      "workspace_edit_anchored",
      JSON.stringify({ files: [{ path: "src/b.ts", edits: [] }] })
    );
    expect(paths).toEqual(["src/b.ts"]);
  });

  it("extracts per-edit paths from workspace_replace edits[]", () => {
    const paths = parseWriteToolPaths(
      "workspace_replace",
      JSON.stringify({
        edits: [
          { path: "src/a.ts", old_string: "a", new_string: "b" },
          { path: "src/b.ts", old_string: "c", new_string: "d" }
        ]
      })
    );
    expect(paths).toEqual(["src/a.ts", "src/b.ts"]);
  });
});

describe("applyEditFailureTracking match_miss", () => {
  it("records match_miss streak and suggested_old_string from diagnostics", async () => {
    const loopCtx = fakeLoopCtx({
      editRecovery: createEditRecoveryState(),
      activeRecoveryMode: undefined,
      qaGateState: {}
    });

    const controls: Array<{ key: string }> = [];
    const suggested = '  <div class="card-title">Activity Log</div>';
    const ctx = {
      regularCalls: [
        tc("1", "workspace_replace", {
          path: "index.html",
          old_string: suggested,
          new_string: `${suggested}\n<button aria-label="A">Export</button>`
        })
      ],
      results: [{ id: "1", name: "workspace_replace", content: matchMissContent(suggested) }],
      loopCtx,
      role: "main",
      resolveModelProfile: async () => ({ preferredEditFormat: "replace" }),
      sink: {
        addSystemMessage: () => undefined,
        addStructuredControl: (key: string) => controls.push({ key })
      }
    } as unknown as PostEffectContext;

    await applyEditFailureTracking(ctx);
    expect(loopCtx.editRecovery.consecutiveMatchMissByPath.get("index.html")).toBe(1);
    expect(
      loopCtx.editRecovery.lastMatchMissAnchorByPath.get("index.html")?.suggestedOldString
    ).toBe(suggested);

    await applyEditFailureTracking({
      ...ctx,
      regularCalls: [
        tc("2", "workspace_replace", {
          path: "index.html",
          old_string: "other",
          new_string: `${suggested}\n<button aria-label="B">Export</button>`
        })
      ],
      results: [{ id: "2", name: "workspace_replace", content: matchMissContent(suggested) }]
    } as unknown as PostEffectContext);

    expect(isMatchMissStreakActive(loopCtx.editRecovery, "index.html")).toBe(true);
    expect(controls.some((c) => c.key === "match-miss-streak")).toBe(true);
  });

  it.each(["local_fragile", "hosted"] as const)(
    "does not arm a match_miss streak from a fan-out of first-attempt misses (%s, G12)",
    async (servingClass) => {
      const loopCtx = fakeLoopCtx({
        editRecovery: createEditRecoveryState(),
        activeRecoveryMode: undefined,
        qaGateState: {},
        taskHarness: { servingClass }
      });
      const paths = [
        "moebel.html",
        "innenausbau.html",
        "haustueren.html",
        "kontakt.html",
        "firma.html",
        "glas.html"
      ];
      const regularCalls = paths.map((path, i) =>
        tc(String(i), "workspace_replace", {
          path,
          old_string: '  <meta name="theme-color" content="#2C2420">',
          new_string: '  <link rel="canonical" href="x">'
        })
      );
      const ctx = {
        regularCalls,
        results: paths.map((_, i) => ({
          id: String(i),
          name: "workspace_replace",
          content: matchMissContent()
        })),
        loopCtx,
        role: "main",
        resolveModelProfile: async () => ({ preferredEditFormat: "replace" }),
        sink: {
          addSystemMessage: () => undefined,
          addStructuredControl: () => undefined
        }
      } as unknown as PostEffectContext;

      await applyEditFailureTracking(ctx);

      for (const path of paths) {
        expect(loopCtx.editRecovery.consecutiveMatchMissByPath.get(path)).toBe(1);
        expect(isMatchMissStreakActive(loopCtx.editRecovery, path, servingClass)).toBe(false);
      }
    }
  );
});
