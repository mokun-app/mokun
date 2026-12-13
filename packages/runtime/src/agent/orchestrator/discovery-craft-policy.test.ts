import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import {
  classifyStructuralPattern,
  formatStructuralPatternRejection
} from "../../tools/structural-pattern-craft.js";
import {
  buildDiscoveryCraftRecoveryMode,
  clearsHighRungDiscoveryRecovery,
  highRungDiscoveryAvailable,
  isDiscoveryCraftRejectionContent,
  isEffectiveHighRungDiscoveryCall,
  requiresHighRungDiscovery
} from "./discovery-craft-policy.js";

function call(name: string, args: Record<string, unknown> = {}): ProviderToolCall {
  return {
    id: `call-${name}`,
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  };
}

describe("classifyStructuralPattern", () => {
  it("accepts AST shapes with metavars or code syntax", () => {
    expect(classifyStructuralPattern("useEffect($FN, [])")).toBe("ok");
    expect(classifyStructuralPattern("try { $$$B } catch ($E) {}")).toBe("ok");
    expect(classifyStructuralPattern("export function foo() {}")).toBe("ok");
  });

  it("rejects paths, routes, and bare literals", () => {
    expect(classifyStructuralPattern("/api/users")).toBe("path_or_route");
    expect(classifyStructuralPattern("/settings/profile")).toBe("path_or_route");
    expect(classifyStructuralPattern("page.tsx")).toBe("path_or_route");
    expect(classifyStructuralPattern("retry budget")).toBe("bare_literal");
    expect(classifyStructuralPattern("")).toBe("empty");
  });

  it("formats a rejection that points at the right tools", () => {
    const msg = formatStructuralPatternRejection("/api/users", "path_or_route");
    expect(msg).toContain("rejected: pattern looks like a path");
    expect(msg).toContain("workspace_search");
    expect(msg).toContain("semantic knowledge search");
    expect(
      formatStructuralPatternRejection(
        "/api/users",
        "path_or_route",
        "workspace_navigate mode=structural"
      )
    ).toContain("workspace_navigate mode=structural rejected:");
    expect(msg).toContain("useEffect");
    expect(msg).not.toMatch(/\/admin\b/i);
  });
});

describe("effective high-rung locate", () => {
  it("does not treat path-pattern structural as high-rung", () => {
    expect(
      isEffectiveHighRungDiscoveryCall(
        call("workspace_search_structural", { pattern: "/api/users" })
      )
    ).toBe(false);
    expect(
      isEffectiveHighRungDiscoveryCall(
        call("workspace_search_structural", { pattern: "useEffect($FN, [])" })
      )
    ).toBe(true);
  });

  it("reports high-rung discovery available when a knowledge tool is registered", () => {
    expect(highRungDiscoveryAvailable(["workspace_search", "search_project_knowledge"])).toBe(true);
  });

  it("arms craft recovery that requires a high-rung locate", () => {
    const mode = buildDiscoveryCraftRecoveryMode("retry budget");
    expect(mode.kind).toBe("discovery_craft");
    expect(requiresHighRungDiscovery(mode)).toBe(true);
    expect(
      isDiscoveryCraftRejectionContent(
        JSON.stringify({ success: false, error_code: "pattern_shape", error: "x rejected: y" })
      )
    ).toBe(true);
    expect(isDiscoveryCraftRejectionContent("[DISCOVERY CRAFT] rejected")).toBe(false);
    expect(
      clearsHighRungDiscoveryRecovery(
        "search_project_knowledge",
        JSON.stringify({ success: true, hits: [] })
      )
    ).toBe(true);
    expect(
      clearsHighRungDiscoveryRecovery(
        "workspace_search_structural",
        JSON.stringify({
          success: false,
          error_code: "pattern_shape",
          error: formatStructuralPatternRejection("x", "bare_literal")
        })
      )
    ).toBe(false);
    // Returned source may contain the literal `"success": false` — must not
    // keep recovery stuck after a real CodeGraph hit.
    expect(
      clearsHighRungDiscoveryRecovery(
        "mcp_codegraph-workspace_codegraph_explore",
        '## Exploration\nconst x = { "success": false };\nexport function ok() {}'
      )
    ).toBe(true);
    expect(
      clearsHighRungDiscoveryRecovery(
        "mcp_codegraph-workspace_codegraph_explore",
        "[BLOCKED: high-rung discovery required] not yet"
      )
    ).toBe(false);
    // Skill package reads clear the episode — high-rung cannot locate there.
    expect(
      clearsHighRungDiscoveryRecovery(
        "read_skill_file",
        '"""LLM-first query planning"""\nfrom __future__ import annotations\n'
      )
    ).toBe(true);
  });
});

describe("every advertised exit satisfies the gate that enforces it (G1/G13)", () => {
  /** A plausible call for a suggested locate tool, with a craft-valid payload. */
  function exemplarCall(name: string): ProviderToolCall {
    if (name === "workspace_search_structural") {
      return call(name, { pattern: "function $NAME($$$)" });
    }
    if (name === "workspace_search") return call(name, { query: "renderScene" });
    if (name === "workspace_read_symbol" || name === "workspace_read_skeleton") {
      return call(name, { path: "src/a.ts", symbol: "renderScene" });
    }
    return call(name, { query: "where is the scene rendered" });
  }

  const registries: Array<{ label: string; tools: string[] }> = [
    {
      label: "full high-rung surface",
      tools: [
        "search_project_knowledge",
        "workspace_search_structural",
        "workspace_find_references",
        "workspace_read_symbol",
        "workspace_search",
        "workspace_read"
      ]
    },
    { label: "codegraph only", tools: ["codegraph_explore", "workspace_search", "workspace_read"] },
    { label: "symbol reader only", tools: ["workspace_read_symbol", "workspace_read"] },
    {
      label: "no high-rung tool at all",
      tools: ["workspace_search", "workspace_read", "workspace_ls"]
    }
  ];

  for (const { label, tools } of registries) {
    it(`buildDiscoveryCraftRecoveryMode suggests only gate-valid tools — ${label}`, () => {
      const mode = buildDiscoveryCraftRecoveryMode("src/app.ts", tools);
      for (const name of mode.suggestedTools ?? []) {
        expect(
          isEffectiveHighRungDiscoveryCall(exemplarCall(name), { registryToolNames: tools })
        ).toBe(true);
      }
    });
  }

  it("accepts a targeted workspace_search as the exit only when nothing better is registered (G1)", () => {
    const bare = ["workspace_search", "workspace_read"];
    expect(
      isEffectiveHighRungDiscoveryCall(exemplarCall("workspace_search"), {
        registryToolNames: bare
      })
    ).toBe(true);
    expect(
      isEffectiveHighRungDiscoveryCall(exemplarCall("workspace_search"), {
        registryToolNames: ["search_project_knowledge", "workspace_search"]
      })
    ).toBe(false);
    // An empty query is not a locate attempt.
    expect(
      isEffectiveHighRungDiscoveryCall(call("workspace_search", { query: "  " }), {
        registryToolNames: bare
      })
    ).toBe(false);
  });

  it("highRungDiscoveryAvailable agrees with the call-level gate on read_symbol (G13 row 3)", () => {
    expect(highRungDiscoveryAvailable(["workspace_read_symbol"])).toBe(true);
    expect(
      isEffectiveHighRungDiscoveryCall(exemplarCall("workspace_read_symbol"), {
        registryToolNames: ["workspace_read_symbol"]
      })
    ).toBe(true);
  });

  it("the fallback-lane exit also CLEARS the episode it satisfies", () => {
    const searchCall = exemplarCall("workspace_search");
    const ok = JSON.stringify({ success: true, matches: 5 });
    const fallbackRegistry = ["workspace_read", "workspace_search"];

    // Without the registry the predicate cannot know `workspace_search` is the
    // advertised exit, so the armed episode never cleared: `tool_choice:
    // "required"` kept forbidding a text answer and every follow-up read was
    // blocked again — the G2 deadlock re-made by the G1 fallback lane.
    expect(clearsHighRungDiscoveryRecovery("workspace_search", ok, searchCall)).toBe(false);
    expect(
      clearsHighRungDiscoveryRecovery("workspace_search", ok, searchCall, fallbackRegistry)
    ).toBe(true);

    // Counter-check: with a real high-rung tool on the wire, a plain text search
    // is NOT the exit and must not clear.
    expect(
      clearsHighRungDiscoveryRecovery("workspace_search", ok, searchCall, [
        ...fallbackRegistry,
        "search_project_knowledge"
      ])
    ).toBe(false);
  });
});

describe("workspace_navigate is classified as the handler it delegates to", () => {
  it("does not count a navigate call with a missing or unknown mode as high-rung", () => {
    expect(isEffectiveHighRungDiscoveryCall(call("workspace_navigate", { query: "auth" }))).toBe(
      false
    );
    expect(
      isEffectiveHighRungDiscoveryCall(call("workspace_navigate", { mode: "grep", query: "auth" }))
    ).toBe(false);
    expect(
      clearsHighRungDiscoveryRecovery(
        "workspace_navigate",
        JSON.stringify({ success: true }),
        call("workspace_navigate", { query: "auth" })
      )
    ).toBe(false);
    expect(
      isEffectiveHighRungDiscoveryCall(
        call("workspace_navigate", { mode: "references", symbol: "x" })
      )
    ).toBe(true);
  });
});
