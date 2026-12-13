import { describe, expect, it } from "vitest";

import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { CHAT_SURFACE_SENTINEL, prepareControllerTools } from "./prepare-tools.js";
import {
  buildComposerCommandContext,
  COMPOSER_COMMAND_SENTINEL,
  composerCommandFromInput,
  listComposerCommands,
  parseComposerInput,
  parseGoalPin,
  resolveComposerCommandHint,
  resolveComposerControlAction,
  stripComposerCommand
} from "./commands.js";

describe("agent commands", () => {
  it("parses the remaining system slash command and treats the rest as messages", () => {
    expect(parseComposerInput("/clear").type).toBe("clear");
    expect(parseComposerInput("/compact").type).toBe("compact");
    expect(parseComposerInput("/unknown")).toEqual({
      type: "message",
      payload: "/unknown"
    });
    expect(parseComposerInput("/attach ./img.png")).toEqual({
      type: "message",
      payload: "/attach ./img.png"
    });
    expect(parseComposerInput("/help")).toEqual({
      type: "message",
      payload: "/help"
    });
  });

  it("lists /compact as a session control without treating it as model intent", () => {
    expect(listComposerCommands("code").some((command) => command.id === "compact")).toBe(true);
    expect(listComposerCommands("chat").some((command) => command.id === "compact")).toBe(true);
    expect(composerCommandFromInput("/compact")).toBeUndefined();
    expect(resolveComposerCommandHint({ id: "compact", source: "builtin" })).toBeUndefined();
    expect(resolveComposerControlAction("/compact")).toBe("compact");
    expect(resolveComposerControlAction("", { id: "compact", source: "builtin" })).toBe("compact");
  });

  it("builds structured composer command hints without turning unknown slash text into commands", () => {
    expect(composerCommandFromInput("/unknown make a thing")).toBeUndefined();

    const hint = composerCommandFromInput("/planner make a two-day Tokyo trip");
    expect(hint).toMatchObject({
      id: "planner",
      preferredTool: "get_artifact_craft",
      artifactType: "planner"
    });
    expect(stripComposerCommand("/planner make a two-day Tokyo trip", hint)).toBe(
      "make a two-day Tokyo trip"
    );
    expect(buildComposerCommandContext(hint)).toContain("Preferred tool: get_artifact_craft");
  });

  it("keeps code-only slash commands off the chat surface", () => {
    expect(listComposerCommands("chat").some((command) => command.category === "Code")).toBe(false);
    expect(listComposerCommands("code").map((command) => command.id)).toEqual(
      expect.arrayContaining(["review", "debug", "fix", "commit", "planner", "table"])
    );
    expect(composerCommandFromInput("/commit prepare a message", "chat")).toBeUndefined();
    expect(composerCommandFromInput("/commit prepare a message", "code")).toMatchObject({
      id: "commit",
      surfaces: ["code"]
    });
    expect(composerCommandFromInput("/table compare options", "chat")).toMatchObject({
      id: "table"
    });
  });

  it("rehydrates builtin hints from the runtime catalog so GUI payloads cannot drift", () => {
    const stale = resolveComposerCommandHint(
      {
        id: "planner",
        source: "builtin",
        instruction: "STALE CLIENT INSTRUCTION",
        preferredTool: "create_artifact"
      },
      "chat"
    );
    expect(stale).toMatchObject({
      id: "planner",
      preferredTool: "get_artifact_craft",
      instruction: expect.stringContaining("planning page")
    });
    expect(buildComposerCommandContext(stale)).not.toContain("STALE CLIENT INSTRUCTION");
    expect(resolveComposerCommandHint({ id: "commit", source: "builtin" }, "chat")).toBeUndefined();
  });

  it("marks user-invoked commands as user evidence", () => {
    const typed = buildComposerCommandContext(composerCommandFromInput("/whiteboard x", "chat"));
    expect(typed?.startsWith(COMPOSER_COMMAND_SENTINEL)).toBe(true);
    expect(typed).toContain("not a suggestion");
  });

  it("parses /goal as a language-free pin", () => {
    expect(parseGoalPin("/goal finish the remaining slices")).toEqual({
      text: "finish the remaining slices",
      goal: true
    });
    expect(parseGoalPin("/goal")).toEqual({ text: "", goal: true });
    expect(parseGoalPin("just continue until done")).toEqual({
      text: "just continue until done",
      goal: false
    });
    expect(composerCommandFromInput("/goal finish the remaining slices")).toBeUndefined();
  });

  describe("report deliverable commands", () => {
    const knownTools = BUILTIN_TOOLS.map((tool) => tool.function.name);
    const toolNamesIn = (text: string): string[] =>
      knownTools.filter((name) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(text));

    it("sends /research output to the research medium without changing the research steps", () => {
      const hint = composerCommandFromInput("/research solid-state batteries, then write a report");
      expect(hint?.preferredTool).toBeUndefined();
      expect(hint?.instruction).toContain("web_search");
      expect(hint?.instruction).toContain("get_artifact_craft with medium research");
      expect(buildComposerCommandContext(hint)).toContain("Command: /research (Research)");
    });

    it("lists /report on chat only and leaves the medium choice to the model", () => {
      expect(listComposerCommands("chat").map((command) => command.id)).toContain("report");
      expect(listComposerCommands("code").map((command) => command.id)).not.toContain("report");
      expect(composerCommandFromInput("/report my notes", "code")).toBeUndefined();

      const hint = composerCommandFromInput("/report the state of solid-state batteries", "chat");
      expect(hint).toMatchObject({ id: "report", preferredTool: "get_artifact_craft" });
      expect(stripComposerCommand("/report the state of batteries", hint)).toBe(
        "the state of batteries"
      );
      const context = buildComposerCommandContext(hint) ?? "";
      expect(context.startsWith(COMPOSER_COMMAND_SENTINEL)).toBe(true);
      expect(context).toContain("Preferred tool: get_artifact_craft");
      expect(context).toContain("medium research");
      expect(context).toContain("medium document");
      expect(resolveComposerCommandHint({ id: "report", source: "builtin" }, "chat")).toMatchObject(
        { id: "report", surfaces: ["chat"] }
      );
    });

    it("names only tools the chat surface offers", async () => {
      const { exposedToolNames } = await prepareControllerTools({
        query: "hello",
        workspaceSummary: `${CHAT_SURFACE_SENTINEL}\nroot: /tmp/mokun-command-vocab`,
        executeBuiltinTool: async () => "",
        taskEnabledMcpServers: new Set<string>(),
        resolveMcpUnavailableServers: () => []
      });
      const offered = new Set(exposedToolNames);
      for (const id of ["research", "report"]) {
        const named = toolNamesIn(composerCommandFromInput(`/${id} x`, "chat")?.instruction ?? "");
        expect(named, id).toContain("get_artifact_craft");
        for (const name of named) expect(offered.has(name), `${id}: ${name}`).toBe(true);
      }
    });
  });
});
