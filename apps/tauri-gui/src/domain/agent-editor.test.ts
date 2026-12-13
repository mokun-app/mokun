import { describe, expect, it } from "vitest";
import {
  agentHandleIssue,
  blankAgentDraft,
  checkAgentDraft,
  descriptionFromPrompt,
  draftFromAgent,
  draftToDefinition,
  effectiveDescription,
  scriptGrantFor,
  scriptGrantState,
  shownNotifyMode,
  uniqueAgentHandle
} from "./agent-editor.js";
import type { AgentView } from "./agents.js";

const agent: AgentView = {
  name: "morning",
  title: "Morning",
  description: "Summarize tickets",
  prompt: "Summarize my tickets.",
  source: "project",
  readOnly: false,
  tools: [],
  triggers: [{ kind: "schedule", every: "weekday", at: "08:00" }],
  grants: ["read_file"],
  notifyMode: "always",
  grantLabels: [],
  paused: false,
  waiting: false
};

describe("agent handle", () => {
  it("validates like the runtime's name rule", () => {
    expect(agentHandleIssue("", [])).toBe("empty");
    expect(agentHandleIssue("-x", [])).toBe("invalid");
    expect(agentHandleIssue("has space", [])).toBe("invalid");
    expect(agentHandleIssue("a".repeat(65), [])).toBe("invalid");
    expect(agentHandleIssue("a".repeat(64), [])).toBeNull();
    expect(agentHandleIssue("Explore", [])).toBe("reserved");
    expect(agentHandleIssue("morning", ["Morning"])).toBe("taken");
    expect(agentHandleIssue("night_1-a", ["morning"])).toBeNull();
  });

  it("leaves a new draft without a handle until the runtime suggests one", () => {
    const draft = blankAgentDraft("project", { title: "Morning overview" });
    expect(draft).toMatchObject({ title: "Morning overview", handle: "", handleEdited: false });
    expect(blankAgentDraft("project", { handle: "mo" })).toMatchObject({
      handle: "mo",
      handleEdited: true
    });
  });
});

describe("agent draft", () => {
  it("takes a description from the first instruction line", () => {
    expect(descriptionFromPrompt("\n## Summarize tickets\nMore")).toBe("Summarize tickets");
    expect(descriptionFromPrompt("x".repeat(200))).toHaveLength(120);
    const draft = { ...blankAgentDraft("project"), prompt: "Do it" };
    expect(effectiveDescription(draft)).toBe("Do it");
    expect(effectiveDescription({ ...draft, description: " Typed " })).toBe("Typed");
  });

  it("blocks saving until handle and instructions are valid", () => {
    const base = { ...blankAgentDraft("project"), handle: "a", handleEdited: true };
    expect(checkAgentDraft({ ...base, prompt: "" }, []).blocking).toBe("prompt");
    expect(checkAgentDraft({ ...base, prompt: "x" }, ["a"])).toEqual({
      handle: "taken",
      blocking: "handle"
    });
    expect(checkAgentDraft({ ...base, prompt: "x" }, []).blocking).toBeNull();
    // An existing agent keeps its own handle without colliding with itself.
    expect(checkAgentDraft(draftFromAgent(agent, "project"), ["morning"]).blocking).toBeNull();
  });

  it("builds the saveAgent definition", () => {
    const draft = {
      ...draftFromAgent(agent, "project"),
      title: " Morning ",
      notifyMode: "when_result" as const
    };
    expect(draftToDefinition(draft, { triggersHidden: false })).toEqual({
      name: "morning",
      description: "Summarize tickets",
      prompt: "Summarize my tickets.",
      title: "Morning",
      model: null,
      thinking: null,
      triggers: agent.triggers,
      grants: ["read_file"],
      skills: [],
      workflow: null,
      notify: { mode: "when_result" },
      // The draft is the whole tool list: an empty one clears the file's.
      tools: [],
      session: "new",
      deliver: [],
      mode: "agent",
      script: null
    });
  });

  it("carries the chosen skills both ways", () => {
    const draft = draftFromAgent({ ...agent, skills: ["pdf", "docx"] }, "project");
    expect(draft.skills).toEqual(["pdf", "docx"]);
    expect(draftToDefinition(draft, { triggersHidden: false })).toMatchObject({
      skills: ["pdf", "docx"]
    });
  });

  it("carries the Ablauf both ways, removes it when cleared and never sends it for a script", () => {
    const draft = draftFromAgent({ ...agent, workflow: "Sign in" }, "project");
    expect(draft.workflow).toBe("Sign in");
    expect(draftToDefinition(draft, { triggersHidden: false }).workflow).toBe("Sign in");
    expect(
      draftToDefinition({ ...draft, workflow: null }, { triggersHidden: false }).workflow
    ).toBe(null);
    const script = { ...draft, mode: "script" as const, script: "ls" };
    expect(draftToDefinition(script, { triggersHidden: false }).workflow).toBeNull();
    expect(blankAgentDraft("project").workflow).toBeNull();
    expect(draftFromAgent(agent, "project").workflow).toBeNull();
  });

  it("carries the thinking level both ways and removes it with the app default", () => {
    const draft = draftFromAgent({ ...agent, thinking: "high" }, "project");
    expect(draft.thinking).toBe("high");
    expect(draftToDefinition(draft, { triggersHidden: false })).toMatchObject({ thinking: "high" });
    const cleared = { ...draft, thinking: null };
    expect(draftToDefinition(cleared, { triggersHidden: false }).thinking).toBeNull();
    expect(blankAgentDraft("project").thinking).toBeNull();
  });

  it("writes tools, one chat, file delivery and a script run", () => {
    const draft = {
      ...draftFromAgent(agent, "project"),
      tools: ["Read"],
      session: "same" as const,
      deliverFile: true,
      mode: "script" as const,
      script: " df -h "
    };
    expect(draftToDefinition(draft, { triggersHidden: false })).toMatchObject({
      tools: ["Read"],
      session: "same",
      deliver: ["file"],
      mode: "script",
      script: "df -h"
    });
  });

  it("writes a cron trigger without an empty `at`", () => {
    const cron = { kind: "schedule", every: "cron", at: "", cron: "0 9 * * 1" } as const;
    const wire = draftToDefinition(
      { ...draftFromAgent(agent, "project"), triggers: [cron] },
      { triggersHidden: false }
    );
    expect(wire.triggers).toEqual([{ kind: "schedule", every: "cron", cron: "0 9 * * 1" }]);
  });

  it("carries the saved agent's one-chat, delivery, script and spent triggers into a draft", () => {
    const once = { kind: "schedule", every: "once", at: "2026-01-02T08:00" } as const;
    const draft = draftFromAgent(
      {
        ...agent,
        triggers: [agent.triggers[0]!, once],
        doneTriggers: [1],
        session: "same",
        deliver: ["file"],
        mode: "script",
        script: "ls",
        tools: ["Read"]
      },
      "project"
    );
    expect(draft).toMatchObject({
      session: "same",
      deliverFile: true,
      mode: "script",
      script: "ls",
      tools: ["Read"]
    });
    expect(draft.spent).toEqual([once]);
    expect(draft.spent[0]).toBe(draft.triggers[1]);
  });

  it("needs a command, not instructions, in script mode", () => {
    const base = { ...blankAgentDraft("project"), handle: "disk", mode: "script" as const };
    expect(checkAgentDraft(base, []).blocking).toBe("script");
    const ready = { ...base, script: "df -h" };
    expect(checkAgentDraft(ready, []).blocking).toBeNull();
    // The command stands in for a description nobody typed.
    expect(effectiveDescription(ready)).toBe("df -h");
  });

  it("starts a draft from a template's definition", () => {
    const draft = blankAgentDraft("project", {
      handle: "invoice-sorter",
      title: "Invoice sorter",
      description: "Sorts",
      prompt: "Sort.",
      tools: ["Read"],
      grants: ["Read"],
      notifyMode: "when_result",
      session: "same",
      deliverFile: true,
      triggers: [{ kind: "folder", path: "~/Downloads" }]
    });
    expect(draft).toMatchObject({
      handle: "invoice-sorter",
      handleEdited: true,
      description: "Sorts",
      tools: ["Read"],
      notifyMode: "when_result",
      session: "same",
      deliverFile: true
    });
    expect(draft.triggers).toHaveLength(1);
  });

  it("leaves the file's triggers alone when the tab hides them", () => {
    const wire = draftToDefinition(draftFromAgent(agent, "project"), { triggersHidden: true });
    expect("triggers" in wire).toBe(false);
    expect("notify" in wire).toBe(false);
  });

  it("turns a read-only agent into a new draft (Copy to Mokun)", () => {
    const copy = draftFromAgent({ ...agent, readOnly: true, source: "claude" }, "project");
    expect(copy.isNew).toBe(true);
    expect(copy.handle).toBe("morning");
  });

  it("pre-fills the prompt and first trigger", () => {
    const trigger = { kind: "schedule", every: "day", at: "07:30" } as const;
    const draft = blankAgentDraft("user", { prompt: "Check mail", trigger });
    expect(draft).toMatchObject({ prompt: "Check mail", scope: "user", triggers: [trigger] });
  });
});

describe("blankAgentDraft from a chat", () => {
  it("fills title, instructions and grants", () => {
    const draft = blankAgentDraft("project", {
      prompt: "File my receipts.",
      title: "Receipts Überblick",
      grants: ["mail_search"]
    });
    expect(draft).toMatchObject({
      title: "Receipts Überblick",
      handleEdited: false,
      prompt: "File my receipts.",
      grants: ["mail_search"]
    });
  });
});

describe("script grants", () => {
  it("grants exactly the command", () => {
    expect(scriptGrantFor(" df -h ")).toBe("Bash(df -h)");
  });

  const scriptAgent: AgentView = {
    ...agent,
    mode: "script",
    script: "df -h",
    grants: ["Bash(df -h)"],
    scriptGranted: true
  };
  const form = { mode: "script" as const, script: "df -h", grants: ["Bash(df -h)"] };

  it("takes the runtime's verdict on the saved script and grants", () => {
    expect(scriptGrantState(form, scriptAgent)).toBe("allowed");
    expect(scriptGrantState(form, { ...scriptAgent, scriptGranted: false })).toBe("notAllowed");
  });

  it("says it is checked when saved while the script or the grants have unsaved edits", () => {
    expect(scriptGrantState({ ...form, script: "df -h /" }, scriptAgent)).toBe("checkedOnSave");
    expect(scriptGrantState({ ...form, grants: [] }, scriptAgent)).toBe("checkedOnSave");
    expect(scriptGrantState({ ...form, grants: ["Bash(df -h)", "Read"] }, scriptAgent)).toBe(
      "checkedOnSave"
    );
    // Order of the grants is no edit.
    const two = { ...scriptAgent, grants: ["a", "Bash(df -h)"] };
    expect(scriptGrantState({ ...form, grants: ["Bash(df -h)", "a"] }, two)).toBe("allowed");
  });

  it("never computes a verdict for an unsaved agent or a runtime that sends none", () => {
    expect(scriptGrantState(form, null)).toBe("checkedOnSave");
    const { scriptGranted: _verdict, ...silent } = scriptAgent;
    void _verdict;
    expect(scriptGrantState(form, silent)).toBe("checkedOnSave");
    const { mode: _mode, ...plain } = scriptAgent;
    void _mode;
    expect(scriptGrantState(form, plain)).toBe("checkedOnSave");
    expect(scriptGrantState({ ...form, mode: "agent" }, scriptAgent)).toBe("checkedOnSave");
  });
});

describe("shown notify mode", () => {
  it("is the pick, else the saved agent's effective mode, else automatic", () => {
    expect(shownNotifyMode({ notifyMode: "never" }, "always")).toBe("never");
    expect(shownNotifyMode({ notifyMode: undefined }, "when_result")).toBe("when_result");
    expect(shownNotifyMode({ notifyMode: undefined }, undefined)).toBe("default");
  });
});

describe("uniqueAgentHandle", () => {
  it("numbers a handle that is taken, without regard to case", () => {
    expect(uniqueAgentHandle("reply", [])).toBe("reply");
    expect(uniqueAgentHandle("reply", ["Reply"])).toBe("reply-2");
    expect(uniqueAgentHandle("reply", ["reply", "reply-2"])).toBe("reply-3");
  });

  it("stays within the handle length", () => {
    const long = "a".repeat(64);
    expect(uniqueAgentHandle(long, [long])).toHaveLength(64);
  });
});

describe("opaque triggers round trip", () => {
  it("writes an entry this client cannot read back exactly as it came, next to the known ones", () => {
    const raw = { kind: "webhook", url: "https://example.org/hook", secret: "s" };
    const opaque = { kind: "opaque", raw } as const;
    const cron = { kind: "schedule", every: "cron", at: "", cron: "0 8 * * *" } as const;
    const draft = {
      ...draftFromAgent(agent, "project"),
      triggers: [opaque, cron, ...agent.triggers]
    };
    const wire = draftToDefinition(draft, { triggersHidden: false }).triggers;
    expect(wire?.[0]).toBe(raw);
    expect(wire?.[1]).toEqual({ kind: "schedule", every: "cron", cron: "0 8 * * *" });
    expect(wire?.[2]).toEqual(agent.triggers[0]);
  });

  it("marks a spent trigger by the wire index even when an unknown entry precedes it", () => {
    const once = { kind: "schedule", every: "once", at: "2026-11-10T09:15" } as const;
    const draft = draftFromAgent(
      {
        ...agent,
        triggers: [{ kind: "opaque", raw: { kind: "webhook" } }, once],
        doneTriggers: [1]
      },
      "project"
    );
    expect(draft.spent).toEqual([once]);
  });
});
