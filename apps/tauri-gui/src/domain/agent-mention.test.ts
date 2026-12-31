import { describe, expect, it } from "vitest";
import {
  agentCompletions,
  agentMentionQuery,
  insertAgentMention,
  parseAgentMention
} from "./agent-mention.js";
import type { AgentView } from "./agents.js";

function agent(name: string, title = name, description = ""): AgentView {
  return {
    name,
    title,
    description,
    prompt: "Do the job.",
    source: "project",
    readOnly: false,
    tools: [],
    triggers: [],
    grants: [],
    notifyMode: "always",
    grantLabels: [],
    paused: false,
    waiting: false,
    status: "idle",
    statusLabel: "Not run yet"
  };
}

const catalog = [
  agent("morning", "Morning overview", "Summarize tickets"),
  agent("tidy-inbox", "Tidy the inbox"),
  agent("Weekly", "Weekly report")
];

describe("agentMentionQuery", () => {
  it("is the text after a leading @ until whitespace is typed", () => {
    expect(agentMentionQuery("@")).toBe("");
    expect(agentMentionQuery("@mor")).toBe("mor");
    expect(agentMentionQuery("@morning ")).toBeNull();
    expect(agentMentionQuery("@morning and more")).toBeNull();
  });

  it("is null when the draft does not start with @", () => {
    expect(agentMentionQuery("hi @morning")).toBeNull();
    expect(agentMentionQuery("/review")).toBeNull();
    expect(agentMentionQuery("")).toBeNull();
  });
});

describe("agentCompletions", () => {
  it("lists every agent for a bare @, handle first", () => {
    expect(agentCompletions(catalog, "").map((row) => row.id)).toEqual([
      "morning",
      "tidy-inbox",
      "Weekly"
    ]);
  });

  it("ranks handle prefix before title prefix before a match anywhere", () => {
    const rows = agentCompletions(
      [agent("zeta", "Inbox sweep"), agent("inbox", "Zeta"), agent("a", "b", "all about inbox")],
      "inbox"
    );
    expect(rows.map((row) => row.id)).toEqual(["inbox", "zeta", "a"]);
  });

  it("matches without case and carries the title, description and sigil", () => {
    const [row] = agentCompletions(catalog, "WEEK");
    expect(row).toEqual({
      id: "Weekly",
      label: "Weekly report",
      category: "Agent",
      detail: "",
      group: "agents",
      sigil: "@"
    });
    expect(agentCompletions(catalog, "nothing-like-it")).toEqual([]);
  });
});

describe("insertAgentMention", () => {
  it("leaves the cursor after the handle, ready for the extra input", () => {
    expect(insertAgentMention("morning")).toBe("@morning ");
  });
});

describe("parseAgentMention", () => {
  it("splits a known handle from the extra input", () => {
    const mention = parseAgentMention("@morning only the urgent ones", catalog);
    expect(mention?.agent.name).toBe("morning");
    expect(mention?.extraText).toBe("only the urgent ones");
  });

  it("accepts a bare handle, any case, and multi-line extra input", () => {
    expect(parseAgentMention("@MORNING", catalog)).toMatchObject({ extraText: "" });
    expect(parseAgentMention("  @weekly\nline one\nline two ", catalog)).toMatchObject({
      agent: { name: "Weekly" },
      extraText: "line one\nline two"
    });
  });

  it("leaves everything else to the chat", () => {
    expect(parseAgentMention("@nobody hello", catalog)).toBeNull();
    expect(parseAgentMention("hello @morning", catalog)).toBeNull();
    expect(parseAgentMention("@morning-extra", catalog)).toBeNull();
    expect(parseAgentMention("/review @morning", catalog)).toBeNull();
    expect(parseAgentMention("@morning", [])).toBeNull();
  });
});
