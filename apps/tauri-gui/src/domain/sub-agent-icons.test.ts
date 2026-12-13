import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SUB_AGENT_FALLBACK_ICON, SUB_AGENT_ICON_KEYS, subAgentIconUrl } from "./sub-agents.js";

const contract = JSON.parse(
  readFileSync(new URL("../../../../contracts/sub-agent-icons.json", import.meta.url), "utf8")
) as { fallback: string; icons: Array<{ name: string; key: string }> };

describe("subAgentIconUrl", () => {
  it("serves a known drink's icon", () => {
    expect(subAgentIconUrl("cortado")).toBe("/sub-agent-icons/cortado.svg");
  });

  it("falls back to espresso for a missing or unknown key", () => {
    expect(subAgentIconUrl(undefined)).toBe("/sub-agent-icons/espresso.svg");
    expect(subAgentIconUrl("tea")).toBe("/sub-agent-icons/espresso.svg");
  });

  it("never builds a path from a value off the wire", () => {
    for (const hostile of ["../../secret", "espresso/../x", "latte.svg", "", " latte"]) {
      expect(subAgentIconUrl(hostile)).toBe("/sub-agent-icons/espresso.svg");
    }
  });
});

describe("contracts/sub-agent-icons.json", () => {
  it("is the known-key list, in the same order", () => {
    expect(SUB_AGENT_ICON_KEYS).toEqual(contract.icons.map((icon) => icon.key));
    expect(SUB_AGENT_FALLBACK_ICON).toBe(contract.fallback);
  });

  it("has an icon file for every key", () => {
    for (const key of SUB_AGENT_ICON_KEYS) {
      const file = new URL(`../../public/sub-agent-icons/${key}.svg`, import.meta.url);
      expect(existsSync(file), key).toBe(true);
    }
  });
});
