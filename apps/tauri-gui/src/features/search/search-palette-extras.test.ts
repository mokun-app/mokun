import { describe, expect, it } from "vitest";
import type { AgentView } from "../../domain/agents.js";
import { matchingAutomations, matchingSettings } from "./search-palette-extras.js";

const agent = (name: string, title: string, description = ""): AgentView =>
  ({ name, title, description, source: "project", paused: false, waiting: false }) as AgentView;

describe("palette automations", () => {
  const agents = [
    agent("weekly-digest", "Weekly digest", "Summarises the inbox"),
    agent("tomato-watch", "Tomato watch", "Checks the beds each morning"),
    agent("beds-report", "Bed report", "Weekly report on the beds"),
    agent("weekly-beds", "Weekly beds", ""),
    agent("weekly-beds-2", "Weekly beds two", "")
  ];

  it("needs every query word in the title, handle or description", () => {
    expect(matchingAutomations(agents, "tomato").map((entry) => entry.name)).toEqual([
      "tomato-watch"
    ]);
    expect(matchingAutomations(agents, "inbox weekly").map((entry) => entry.name)).toEqual([
      "weekly-digest"
    ]);
    expect(matchingAutomations(agents, "TOMATO-WATCH")).toHaveLength(1);
    expect(matchingAutomations(agents, "nothing here")).toEqual([]);
    expect(matchingAutomations(agents, "  ")).toEqual([]);
  });

  it("lists at most three", () => {
    expect(matchingAutomations(agents, "weekly")).toHaveLength(3);
  });
});

describe("palette settings", () => {
  it("finds rows of the offered categories and names where they live", () => {
    const hits = matchingSettings("api key", ["providers", "context"]);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]).toMatchObject({ category: "providers", place: "Providers" });
    expect(matchingSettings("api key", ["context"])).toEqual([]);
    expect(matchingSettings("", ["providers"])).toEqual([]);
  });
});
