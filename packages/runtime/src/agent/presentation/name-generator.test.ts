import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SUB_AGENT_DRINKS, generateSubAgentName, subAgentIconKey } from "./name-generator.js";

describe("sub-agent icon contract", () => {
  it("lists the drinks in the order of contracts/sub-agent-icons.json", () => {
    const contract = JSON.parse(
      readFileSync(
        new URL("../../../../../contracts/sub-agent-icons.json", import.meta.url),
        "utf8"
      )
    ) as { icons: { name: string; key: string }[] };
    expect(SUB_AGENT_DRINKS).toEqual(contract.icons);
  });
});

describe("subAgentIconKey", () => {
  it("maps a drink to its key, with or without a generation suffix", () => {
    expect(subAgentIconKey("Cortado")).toBe("cortado");
    expect(subAgentIconKey("Cortado_3")).toBe("cortado");
  });

  it("gives every generated name its drink's cup", () => {
    for (let index = 0; index < SUB_AGENT_DRINKS.length * 2; index++) {
      const name = generateSubAgentName();
      expect(SUB_AGENT_DRINKS.map((drink) => drink.key)).toContain(subAgentIconKey(name));
    }
  });

  it("gives a name that is no drink one stable cup from the list", () => {
    const keys = SUB_AGENT_DRINKS.map((drink) => drink.key);
    for (const name of ["Glyph", "Quill", "release-notes-writer", "Prüfer"]) {
      expect(keys).toContain(subAgentIconKey(name));
      expect(subAgentIconKey(name)).toBe(subAgentIconKey(name));
    }
    const spread = new Set(
      ["Glyph", "Quill", "Ember", "Harbor", "Lattice", "Orbit"].map(subAgentIconKey)
    );
    expect(spread.size).toBeGreaterThan(1);
  });
});
