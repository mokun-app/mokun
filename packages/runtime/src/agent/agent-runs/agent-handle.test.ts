import { describe, expect, it } from "vitest";

import { checkAgentHandle, suggestAgentHandle } from "./agent-handle.js";

describe("suggestAgentHandle", () => {
  it("drops marks and folds letters to ASCII", () => {
    expect(suggestAgentHandle("Wöchentlicher Überblick", [])).toBe("wochentlicher-uberblick");
    expect(suggestAgentHandle("Straße Œuvre", [])).toBe("strasse-oeuvre");
    expect(suggestAgentHandle("  Morning   digest!  ", [])).toBe("morning-digest");
  });

  it("falls back for a title without Latin letters or digits", () => {
    expect(suggestAgentHandle("毎朝の要約", [])).toBe("agent");
    expect(suggestAgentHandle("", [])).toBe("agent");
  });

  it("stays unique against existing names, ignoring case", () => {
    expect(suggestAgentHandle("Digest", ["Digest"])).toBe("digest-2");
    expect(suggestAgentHandle("Digest", ["digest", "digest-2"])).toBe("digest-3");
  });

  it("keeps the handle inside the name limit and never ends on a dash", () => {
    const handle = suggestAgentHandle(`${"word ".repeat(40)}end`, []);
    expect(handle.length).toBeLessThanOrEqual(60);
    expect(handle.endsWith("-")).toBe(false);
  });

  it("never offers a reserved name", () => {
    expect(suggestAgentHandle("General", [])).toBe("agent");
    expect(suggestAgentHandle("Explore", ["agent"])).toBe("agent-2");
  });
});

describe("checkAgentHandle", () => {
  const taken = ["Digest"];
  const check = (handle: string) => checkAgentHandle(handle, "Morning digest", taken);

  it("accepts a free handle", () => {
    expect(check("morning")).toEqual({ name: "morning", valid: true });
  });

  it("names invalid characters and offers a handle", () => {
    expect(check("my digest!")).toMatchObject({
      valid: false,
      problem: "characters",
      name: "my-digest",
      reason:
        "Use letters, numbers, - and _ (up to 64 characters, starting with a letter or number)."
    });
    expect(check("-x").problem).toBe("characters");
  });

  it("refuses a handle that is too long", () => {
    const result = check("a".repeat(65));
    expect(result.problem).toBe("length");
    expect(result.name.length).toBeLessThanOrEqual(64);
  });

  it("refuses a reserved handle", () => {
    expect(check("General")).toMatchObject({
      problem: "reserved",
      reason: "This handle is reserved for a built-in sub-agent."
    });
  });

  it("refuses a taken handle, ignoring case, and offers the next one", () => {
    expect(check("digest")).toMatchObject({
      problem: "taken",
      name: "digest-2",
      reason: "Another automation already uses this handle. Try @digest-2."
    });
  });

  it("says nothing about an empty field and suggests from the title", () => {
    expect(check("")).toEqual({ name: "morning-digest", valid: false, problem: "empty" });
  });
});
