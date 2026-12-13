import { describe, expect, it } from "vitest";

import { suggestAgentHandle } from "./agent-handle.js";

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
