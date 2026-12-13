import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { loadAgentCatalog } from "./agent-definitions.js";
import {
  AgentDefinitionWriteError,
  deleteAgentDefinition,
  inlineAgentEntry,
  saveAgentDefinition
} from "./agent-definition-writer.js";

function layout() {
  return {
    workspaceRoot: makeTempDirSync("mokun-agent-writer-ws-"),
    configDir: makeTempDirSync("mokun-agent-writer-cfg-"),
    homeDir: makeTempDirSync("mokun-agent-writer-home-")
  };
}

describe("agent definition writer", () => {
  it("creates the project agent folder when a definition is saved", () => {
    const paths = layout();
    const dir = path.join(paths.workspaceRoot, ".mokun", "agents");
    expect(existsSync(dir)).toBe(false);
    saveAgentDefinition(paths, "project", { name: "first", description: "d", prompt: "Do it." });
    expect(existsSync(path.join(dir, "first.md"))).toBe(true);
  });

  it("round-trips every managed field through the catalog", () => {
    const paths = layout();
    saveAgentDefinition(paths, "project", {
      name: "morning-brief",
      title: "Morgenübersicht: Tickets",
      description: "Summarize open tickets",
      prompt: "List the tickets by priority.",
      model: { provider: "lmstudio", id: "qwen-test-35b" },
      tools: ["Read", "mcp__tickets__list"],
      triggers: [
        { kind: "schedule", every: "weekday", at: "08:00" },
        { kind: "schedule", every: "week", at: "17:30", days: ["mon", "fri"] },
        { kind: "folder", path: "~/Inbox Docs", pattern: "*.pdf", recursive: false }
      ],
      grants: ["mcp__tickets__list", "mcp__notes__create(*)"],
      notify: { mode: "when_result" },
      paused: true
    });

    const catalog = loadAgentCatalog(paths);
    const agent = catalog.agents[0]!;
    expect(catalog.diagnostics).toEqual([]);
    expect(agent).toMatchObject({
      name: "morning-brief",
      title: "Morgenübersicht: Tickets",
      source: "project",
      readOnly: false,
      prompt: "List the tickets by priority.",
      model: { provider: "lmstudio", id: "qwen-test-35b" },
      grants: ["mcp__tickets__list", "mcp__notes__create(*)"],
      notify: { mode: "when_result" },
      paused: true
    });
    expect(agent.triggers).toEqual([
      { kind: "schedule", every: "weekday", at: "08:00" },
      { kind: "schedule", every: "week", at: "17:30", days: ["mon", "fri"] },
      { kind: "folder", path: "~/Inbox Docs", pattern: "*.pdf", recursive: false }
    ]);
  });

  it("keeps unknown keys and the body on update, and removes emptied fields", () => {
    const paths = layout();
    const dir = path.join(paths.configDir, "agents");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, "digest.md"),
      '---\nname: digest\ndescription: Old\ncustom: {"a": [1, 2]}\ngrants: ["x"]\n---\nOriginal body.\n'
    );

    saveAgentDefinition(paths, "user", { name: "digest", description: "New", grants: [] });

    const text = readFileSync(path.join(dir, "digest.md"), "utf8");
    expect(text).toContain("Original body.");
    expect(text).not.toContain("grants");
    const agent = loadAgentCatalog(paths).agents[0]!;
    expect(agent.description).toBe("New");
    expect(agent.prompt).toBe("Original body.");
    expect(readFileSync(path.join(dir, "digest.md"), "utf8")).toContain('custom: {"a":[1,2]}');
  });

  it("writes the Ablauf an agent run starts with and refuses it in script mode", () => {
    const paths = layout();
    const base = { name: "checker", description: "d", prompt: "Report the status." };
    saveAgentDefinition(paths, "project", { ...base, workflow: "Open status page" });
    const read = () =>
      loadAgentCatalog({ ...paths, homeDir: paths.homeDir }).agents.find(
        (a) => a.name === "checker"
      );
    expect(read()?.workflow).toBe("Open status page");
    saveAgentDefinition(paths, "project", { ...base, workflow: null });
    expect(read()?.workflow).toBeUndefined();
    expect(() =>
      saveAgentDefinition(paths, "project", { ...base, workflow: "x".repeat(121) })
    ).toThrow(/invalid agent fields/);
    expect(() =>
      saveAgentDefinition(paths, "project", {
        ...base,
        workflow: "Open status page",
        mode: "script",
        script: "ls"
      })
    ).toThrow(/ignored with mode: script/);
  });

  it("refuses read-only sources, bad names and invalid fields", () => {
    const paths = layout();
    const base = { name: "helper", description: "d", prompt: "p" };
    expect(() => saveAgentDefinition(paths, "claude-user", base)).toThrow(
      AgentDefinitionWriteError
    );
    expect(() => deleteAgentDefinition(paths, "claude-plugin", "helper")).toThrow(
      AgentDefinitionWriteError
    );
    expect(() => saveAgentDefinition(paths, "project", { ...base, name: "../x" })).toThrow();
    expect(() => saveAgentDefinition(paths, "project", { ...base, name: "explore" })).toThrow();
    expect(() =>
      saveAgentDefinition(paths, "project", {
        ...base,
        triggers: [{ kind: "schedule", every: "day", at: "25:00" }]
      })
    ).toThrow(/invalid agent fields/);
    expect(existsSync(path.join(paths.workspaceRoot, ".mokun"))).toBe(false);
  });

  it("writes notify.mode only, reads the legacy done, and toggles paused", () => {
    const paths = layout();
    const file = path.join(paths.configDir, "agents", "watch.md");
    const base = { name: "watch", description: "d", prompt: "p" };

    saveAgentDefinition(paths, "user", { ...base, notify: { done: false }, paused: true });
    expect(readFileSync(file, "utf8")).toContain('notify: {"mode":"never"}');
    expect(readFileSync(file, "utf8")).toContain("paused: true");
    expect(loadAgentCatalog(paths).agents[0]).toMatchObject({
      notify: { mode: "never", done: false },
      paused: true
    });

    writeFileSync(file, "---\nname: watch\ndescription: d\nnotify: { done: true }\n---\np\n");
    expect(loadAgentCatalog(paths).agents[0]!.notify).toEqual({ mode: "always", done: true });

    saveAgentDefinition(paths, "user", { ...base, paused: false, notify: null });
    const text = readFileSync(file, "utf8");
    expect(text).not.toContain("paused");
    expect(text).not.toContain("notify");
    expect(loadAgentCatalog(paths).agents[0]!.paused).toBeUndefined();
  });

  it("writes session and deliver, drops `new`, and refuses unknown values", () => {
    const paths = layout();
    const file = path.join(paths.configDir, "agents", "keep.md");
    const base = { name: "keep", description: "d", prompt: "p" };

    saveAgentDefinition(paths, "user", { ...base, session: "same", deliver: ["file"] });
    const text = readFileSync(file, "utf8");
    expect(text).toContain("session: same");
    expect(text).toContain("deliver: [file]");
    expect(loadAgentCatalog(paths).agents[0]).toMatchObject({ session: "same", deliver: ["file"] });

    saveAgentDefinition(paths, "user", { ...base, session: "new", deliver: [] });
    expect(readFileSync(file, "utf8")).not.toMatch(/session|deliver/);

    expect(() =>
      saveAgentDefinition(paths, "user", { ...base, deliver: ["mail" as never] })
    ).toThrow(/invalid agent fields/);
    writeFileSync(
      file,
      "---\nname: keep\ndescription: d\nsession: forever\ndeliver: file\n---\np\n"
    );
    expect(loadAgentCatalog(paths).agents[0]).toMatchObject({ deliver: ["file"] });
    expect(loadAgentCatalog(paths).agents[0]!.session).toBeUndefined();
  });

  it("writes skills, removes them with an empty list and keeps old files at none", () => {
    const paths = layout();
    const file = path.join(paths.configDir, "agents", "skilled.md");
    const base = { name: "skilled", description: "d", prompt: "p" };

    saveAgentDefinition(paths, "user", base);
    expect(loadAgentCatalog(paths).agents[0]!.skills).toBeUndefined();

    saveAgentDefinition(paths, "user", { ...base, skills: ["pdf", "docx"] });
    expect(readFileSync(file, "utf8")).toContain("skills: [pdf, docx]");
    expect(loadAgentCatalog(paths).agents[0]).toMatchObject({ skills: ["pdf", "docx"] });

    saveAgentDefinition(paths, "user", { ...base, skills: [] });
    expect(readFileSync(file, "utf8")).not.toContain("skills");
  });

  it("writes thinking, removes it with null, and refuses an id the picker cannot spell", () => {
    const paths = layout();
    const file = path.join(paths.configDir, "agents", "deep.md");
    const base = { name: "deep", description: "d", prompt: "p" };

    saveAgentDefinition(paths, "user", { ...base, thinking: "high" });
    expect(readFileSync(file, "utf8")).toContain("thinking: high");
    expect(loadAgentCatalog(paths).agents[0]).toMatchObject({ thinking: "high" });

    saveAgentDefinition(paths, "user", { ...base, description: "d2" });
    expect(loadAgentCatalog(paths).agents[0]!.thinking).toBe("high");

    saveAgentDefinition(paths, "user", { ...base, thinking: null });
    expect(readFileSync(file, "utf8")).not.toContain("thinking");

    expect(() => saveAgentDefinition(paths, "user", { ...base, thinking: "very deep!" })).toThrow(
      /invalid agent fields/
    );
    writeFileSync(file, "---\nname: deep\ndescription: d\nthinking: 5 stars\n---\np\n");
    const catalog = loadAgentCatalog(paths);
    expect(catalog.agents[0]!.thinking).toBeUndefined();
    expect(catalog.diagnostics.map((d) => d.message)).toEqual([
      expect.stringContaining('"thinking" must be a level id')
    ]);
  });

  it("writes mode script with its command and refuses it without one", () => {
    const paths = layout();
    const base = { name: "job", description: "d", prompt: "p" };
    expect(() => saveAgentDefinition(paths, "user", { ...base, mode: "script" })).toThrow(
      /invalid agent fields/
    );
    saveAgentDefinition(paths, "user", { ...base, mode: "script", script: "make report" });
    expect(loadAgentCatalog(paths).agents[0]).toMatchObject({
      mode: "script",
      script: "make report"
    });
    saveAgentDefinition(paths, "user", { ...base, mode: "agent" });
    const file = path.join(paths.configDir, "agents", "job.md");
    expect(readFileSync(file, "utf8")).not.toMatch(/^(mode|script):/m);
    writeFileSync(file, "---\nname: job\ndescription: d\nmode: script\n---\np\n");
    expect(loadAgentCatalog(paths).agents[0]!.mode).toBeUndefined();
  });

  it("refuses an unknown notify mode", () => {
    const paths = layout();
    expect(() =>
      saveAgentDefinition(paths, "user", {
        name: "bad",
        description: "d",
        prompt: "p",
        notify: { mode: "loud" as never }
      })
    ).toThrow(/invalid agent fields/);
  });

  it("deletes a definition and reports a missing one", () => {
    const paths = layout();
    saveAgentDefinition(paths, "project", { name: "gone", description: "d", prompt: "p" });
    expect(deleteAgentDefinition(paths, "project", "gone")).toBe(true);
    expect(deleteAgentDefinition(paths, "project", "gone")).toBe(false);
    expect(loadAgentCatalog(paths).agents).toEqual([]);
  });

  it("drops an invalid trigger from a hand-written file with a diagnostic", () => {
    const paths = layout();
    const dir = path.join(paths.workspaceRoot, ".mokun", "agents");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, "mixed.md"),
      [
        "---",
        "name: mixed",
        "description: Mixed triggers",
        "triggers:",
        '  - { kind: schedule, every: weekday, at: "08:00" }',
        '  - { kind: schedule, every: weekday, at: "25:99" }',
        "  - { kind: webhook, url: x }",
        "  - { kind: folder }",
        'grants: ["ok_rule", 5]',
        "---",
        "Work.",
        ""
      ].join("\n")
    );
    const catalog = loadAgentCatalog(paths);
    expect(catalog.agents[0]!.triggers).toEqual([
      { kind: "schedule", every: "weekday", at: "08:00" }
    ]);
    expect(catalog.agents[0]!.grants).toEqual(["ok_rule"]);
    expect(catalog.diagnostics.map((d) => d.message)).toEqual([
      expect.stringContaining('at must be a "HH:MM" string'),
      expect.stringContaining("unknown kind (webhook)"),
      expect.stringContaining('"path" is missing'),
      expect.stringContaining("grant dropped")
    ]);
    expect(catalog.diagnostics.every((d) => d.path.endsWith("mixed.md"))).toBe(true);
  });
});

describe("inlineAgentEntry", () => {
  const draft = { name: "sketch", description: "A draft", prompt: " Do it. ", grants: ["Read"] };

  it("describes a validated entry and writes nothing", () => {
    const entry = inlineAgentEntry("project", { ...draft, tools: ["Read"] });
    expect(entry).toMatchObject({
      name: "sketch",
      prompt: "Do it.",
      source: "project",
      grants: ["Read"],
      readOnly: false
    });
    expect(entry.tools).toBeDefined();
  });

  it("refuses what a save refuses", () => {
    expect(() => inlineAgentEntry("project", { ...draft, description: " " })).toThrow(
      /description/
    );
    expect(() => inlineAgentEntry("project", { ...draft, prompt: "" })).toThrow(/instructions/);
    expect(() => inlineAgentEntry("project", { ...draft, name: "general" })).toThrow(/reserved/);
    expect(() =>
      inlineAgentEntry("project", {
        ...draft,
        triggers: [{ kind: "schedule", every: "never" } as never]
      })
    ).toThrow(/invalid/);
    expect(() => inlineAgentEntry("claude-project", draft)).toThrow(/read-only/);
  });
});
