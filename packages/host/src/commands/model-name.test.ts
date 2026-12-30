import { describe, expect, it, vi } from "vitest";

import { resolveModelName } from "./model-name.js";

const choices = [
  { provider: "harbour", model: "tide-large" },
  { provider: "lighthouse", model: "tide-large" },
  { provider: "lighthouse", model: "acme/buoy-1" }
];
const listed = () => Promise.resolve({ provider: "harbour", models: ["tide-large", "gull-mini"] });

describe("resolveModelName", () => {
  it("takes provider/model and an id only one provider has, without listing anything", async () => {
    const list = vi.fn(listed);
    expect(await resolveModelName("lighthouse/tide-large", choices, list)).toEqual({
      provider: "lighthouse",
      model: "tide-large"
    });
    expect(await resolveModelName("acme/buoy-1", choices, list)).toEqual({
      provider: "lighthouse",
      model: "acme/buoy-1"
    });
    expect(list).not.toHaveBeenCalled();
  });

  it("names the candidates of an id two providers list", async () => {
    expect(await resolveModelName("tide-large", choices, listed)).toEqual({
      error:
        "several providers list tide-large, use one of: harbour/tide-large, lighthouse/tide-large"
    });
  });

  it("takes a listed model of the default provider that is not in the menu", async () => {
    expect(await resolveModelName("gull-mini", choices, listed)).toEqual({
      provider: "harbour",
      model: "gull-mini"
    });
  });

  it("refuses an unknown name and says which there are", async () => {
    expect(await resolveModelName("kelp", choices, listed)).toEqual({
      error:
        "there is no model kelp, there are: harbour/tide-large, lighthouse/tide-large, lighthouse/acme/buoy-1, gull-mini"
    });
  });

  it("names only the closest of many", async () => {
    const many = Array.from({ length: 40 }, (_, at) => ({
      provider: "harbour",
      model: `net-${at}`
    }));
    const answer = await resolveModelName("tide-larg", [...many, ...choices], listed);
    const { error } = answer as { error: string };
    expect(error).toMatch(/^there is no model tide-larg, the closest are: harbour\/tide-large, /);
    expect(error.split(", ")).toHaveLength(6);
    expect(error).toContain("`mokun models list` shows all");
  });
});
