import { describe, expect, it } from "vitest";

import { designProjectSentinel } from "../contracts/design-project-sentinel.js";
import {
  CHAT_TOOL_GROUP_LABELS,
  CHAT_TOOL_GROUP_MEMBERS,
  CHAT_TOOL_GROUP_ORDER,
  DESIGN_PROJECT_TOOL_NAMES,
  buildChatToolCatalog,
  isToolAllowedForClientProfile,
  resolveChatClientProfile,
  resolveChatToolSurface
} from "./chat-tool-profiles.js";
import {
  CHAT_DEFAULT_DEFERRED_TOOLS,
  isChatToolDeferrable,
  isChatToolDeferredByDefault,
  resolveChatDeferredToolNames
} from "./chat-tool-surface.js";

describe("resolveChatToolSurface (fixed chat builtins)", () => {
  it("offers every catalog group member plus memory, once, with no loader tool", () => {
    const surface = resolveChatToolSurface();
    expect(new Set(surface).size).toBe(surface.length);
    for (const group of CHAT_TOOL_GROUP_ORDER) {
      for (const name of CHAT_TOOL_GROUP_MEMBERS[group]) expect(surface, name).toContain(name);
    }
    expect(surface).toContain("extract_memory");
    expect(surface).toContain("recall_memories");
    expect(surface).not.toContain("enable_tool_group");
  });

  it("never depends on anything but the client profile", () => {
    expect(resolveChatToolSurface("default")).toEqual(resolveChatToolSurface());
  });
});

describe("chat capability catalog (GUI hint)", () => {
  it("lists only groups with offered tools, in catalog order, with label and summary", () => {
    const catalog = buildChatToolCatalog([
      "web_search",
      "web_fetch",
      "deep_research",
      "update_todo_list"
    ]);
    expect(catalog.map((group) => group.id)).toEqual(["web", "tasks"]);
    for (const group of catalog) {
      expect(group.label).toBe(CHAT_TOOL_GROUP_LABELS[group.id]);
      expect(group.summary.length).toBeGreaterThan(0);
      expect(group.toolNames.length).toBeGreaterThan(0);
    }
    expect(catalog.find((group) => group.id === "web")?.toolNames).toEqual([
      "web_search",
      "web_fetch",
      "deep_research"
    ]);
  });

  it("labels the code id as Shell & Verify and keeps IDE/git/planning tools off chat", () => {
    expect(CHAT_TOOL_GROUP_LABELS.code).toBe("Shell & Verify");
    const surface = resolveChatToolSurface();
    for (const name of [
      "workspace_find_references",
      "scip_index_workspace",
      "workspace_rename_symbol",
      "git_commit",
      "project_map",
      "workspace_quality_scan",
      "web_collect",
      "web_scrape"
    ]) {
      expect(surface, name).not.toContain(name);
    }
  });
});

describe("design project profile", () => {
  const summary = (outputType: "website" | "dashboard" | "wireframe" | "object_3d") =>
    `[MOKUN_CHAT_MODE]\nDesign project (output: ${outputType}).\n${designProjectSentinel(outputType)}`;

  it("reads the declared output type from the chat summary", () => {
    expect(resolveChatClientProfile(summary("dashboard"))).toBe("design-project:dashboard");
    expect(resolveChatClientProfile(summary("website"))).toBe("design-project:website");
    // Output type ids may carry digits.
    expect(resolveChatClientProfile(summary("object_3d"))).toBe("design-project:object_3d");
    expect(resolveChatClientProfile("[MOKUN_CHAT_MODE]")).toBe("default");
    // Only the runtime-written marker counts, not prose that mentions it.
    expect(resolveChatClientProfile('see [MOKUN_DESIGN_PROJECT output="website"] here')).toBe(
      "default"
    );
  });

  it("narrows only the chat catalog, adds the output type's own renderer", () => {
    const website = resolveChatToolSurface("design-project:website");
    expect(website.every((name) => DESIGN_PROJECT_TOOL_NAMES.has(name))).toBe(true);
    for (const name of ["create_document", "shell_exec", "run_analysis"]) {
      expect(website, name).not.toContain(name);
    }
    expect(resolveChatToolSurface("design-project:wireframe")).toContain(
      "create_whiteboard_artifact"
    );
    expect(resolveChatToolSurface("design-project:research")).toContain("deep_research");
    expect(website).not.toContain("deep_research");
    // `auto` picks its medium later: every type's own tools, still no Office or shell.
    const auto = resolveChatToolSurface("design-project:auto");
    for (const name of ["create_whiteboard_artifact", "browser", "deep_research"]) {
      expect(auto, name).toContain(name);
    }
    for (const name of ["create_document", "shell_exec", "run_analysis"]) {
      expect(auto, name).not.toContain(name);
    }
    // MCP, sub-agents and the MCP loader are not catalog members: default rules.
    for (const name of ["mcp_figma_get_file", "spawn_subagent", "enable_mcp_server"]) {
      expect(isToolAllowedForClientProfile("design-project:website", name), name).toBe(true);
    }
  });
});

describe("memory-off chat space", () => {
  const summary = (memory: "on" | "off") =>
    `[MOKUN_CHAT_MODE]\n[MOKUN_CHAT_PROJECT name="Notes"]\nMemory: ${memory}.`;

  it("keeps the memory tools on the surface so a save can offer the opt-in", () => {
    expect(resolveChatClientProfile(summary("off"))).toBe("default");
    expect(resolveChatToolSurface("default")).toContain("extract_memory");
    expect(resolveChatToolSurface("default")).toContain("recall_memories");
  });

  it("keeps memory off the design surface, which never has any", () => {
    expect(resolveChatToolSurface("design-project:website")).not.toContain("recall_memories");
  });
});

describe("resolveChatDeferredToolNames (default pool, switches, pins)", () => {
  it("defers only deferrable tools the chat surface offers", () => {
    const surface = new Set(resolveChatToolSurface("default"));
    for (const name of CHAT_DEFAULT_DEFERRED_TOOLS) {
      expect(isChatToolDeferrable(name), name).toBe(true);
      expect(surface.has(name), name).toBe(true);
    }
    expect(new Set(CHAT_DEFAULT_DEFERRED_TOOLS).size).toBe(CHAT_DEFAULT_DEFERRED_TOOLS.length);
  });

  it("keeps the proactive UI tools on the wire", () => {
    for (const name of ["mark_chapter", "suggest_followups"]) {
      expect(isChatToolDeferredByDefault(name), name).toBe(false);
      expect(resolveChatDeferredToolNames().has(name), name).toBe(false);
    }
  });

  it("defers the default pool when the user changed nothing", () => {
    expect([...resolveChatDeferredToolNames()].sort()).toEqual(
      [...CHAT_DEFAULT_DEFERRED_TOOLS].sort()
    );
  });

  it("adds what the user switched off, and never the Integrations door", () => {
    const deferred = resolveChatDeferredToolNames({
      switchedOff: ["web_fetch", "call_mcp_tool", "not_a_tool"]
    });
    expect(deferred.has("web_fetch")).toBe(true);
    expect(deferred.has("call_mcp_tool")).toBe(false);
    expect(deferred.has("not_a_tool")).toBe(false);
    expect(deferred.has("create_document")).toBe(true);
  });

  it("lets a pin win over the default pool and over a switch", () => {
    const deferred = resolveChatDeferredToolNames({
      switchedOff: ["web_fetch"],
      pinnedOn: ["create_document", "web_fetch"]
    });
    expect(deferred.has("create_document")).toBe(false);
    expect(deferred.has("web_fetch")).toBe(false);
    expect(deferred.has("create_presentation")).toBe(true);
  });

  it("applies the default pool to the general chat only, and switches only to tools the profile allows", () => {
    expect(resolveChatDeferredToolNames({}, "design-project:website").size).toBe(0);
    const switched = resolveChatDeferredToolNames(
      { switchedOff: ["workspace_browser_verify", "create_document", "run_analysis"] },
      "design-project:website"
    );
    expect([...switched]).toEqual(["workspace_browser_verify"]);
  });
});
