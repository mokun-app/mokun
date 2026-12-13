import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { linkProjectId, parseAgentRunLink, LINK_TEXT_MAX } from "./agent-deep-link.js";

describe("parseAgentRunLink", () => {
  it("reads name, project and text", () => {
    expect(
      parseAgentRunLink("mokun://agent/run?name=morning&project=Alpha&text=only%20the%20urgent")
    ).toEqual({ name: "morning", project: "Alpha", text: "only the urgent" });
    expect(parseAgentRunLink("mokun://agent/run?name=morning")).toEqual({ name: "morning" });
    expect(parseAgentRunLink("MOKUN://agent/run/?name=morning&text=")).toEqual({
      name: "morning"
    });
  });

  it("refuses other hosts, paths, schemes and handles that are not valid", () => {
    expect(parseAgentRunLink("mokun://agent/delete?name=a")).toBeNull();
    expect(parseAgentRunLink("mokun://settings/run?name=a")).toBeNull();
    expect(parseAgentRunLink("https://agent/run?name=a")).toBeNull();
    expect(parseAgentRunLink("mokun://agent/run")).toBeNull();
    expect(parseAgentRunLink("mokun://agent/run?name=../etc")).toBeNull();
    expect(parseAgentRunLink("mokun://agent/run?name=-x")).toBeNull();
    expect(parseAgentRunLink("not a url")).toBeNull();
  });

  it("cuts an oversized text at a character boundary", () => {
    const text = "é".repeat(LINK_TEXT_MAX + 50);
    const link = parseAgentRunLink(`mokun://agent/run?name=a&text=${encodeURIComponent(text)}`);
    expect(Array.from(link?.text ?? "")).toHaveLength(LINK_TEXT_MAX);
  });
});

interface FixtureCase {
  name: string;
  url?: string;
  expect?: { name: string; project?: string; text?: string } | null;
  generated?: { name: string; unit: string; count: number; keepUnits: number };
}

// `contracts/agent-deep-link.json` is the cross-client table: the Mac's AgentDeepLinkParser reads
// the same cases (AgentDeepLinkTests).
const fixture = JSON.parse(
  readFileSync(new URL("../../../../contracts/agent-deep-link.json", import.meta.url), "utf8")
) as { maxTextCharacters: number; cases: FixtureCase[] };

describe("contracts/agent-deep-link.json", () => {
  it("states the same text limit", () => {
    expect(fixture.maxTextCharacters).toBe(LINK_TEXT_MAX);
  });

  it.each(fixture.cases.filter((entry) => entry.url !== undefined))("$name", (entry) => {
    expect(parseAgentRunLink(entry.url ?? "")).toEqual(entry.expect);
  });

  it.each(fixture.cases.filter((entry) => entry.generated !== undefined))("$name", (entry) => {
    const { name, unit, count, keepUnits } = entry.generated ?? {
      name: "",
      unit: "",
      count: 0,
      keepUnits: 0
    };
    const url = `mokun://agent/run?name=${name}&text=${encodeURIComponent(unit.repeat(count))}`;
    expect(parseAgentRunLink(url)).toEqual({ name, text: unit.repeat(keepUnits) });
  });
});

describe("linkProjectId", () => {
  const projects = [
    { id: "p1", name: "Alpha" },
    { id: "p2", name: "Beta" }
  ];

  it("matches an id first, then a name without case", () => {
    expect(linkProjectId("p2", projects)).toBe("p2");
    expect(linkProjectId("alpha", projects)).toBe("p1");
    expect(linkProjectId("gamma", projects)).toBeNull();
    expect(linkProjectId(undefined, projects)).toBeNull();
  });
});
