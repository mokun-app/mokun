import { CapabilityRegistry } from "@mokun/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ModelCommandEnv } from "./model-env.js";
import {
  runModelsCurrentCommand,
  runModelsListCommand,
  runModelsSetDefaultCommand
} from "./models.js";

const env = (over: Partial<ModelCommandEnv> = {}): ModelCommandEnv => ({
  defaultPick: { provider: "harbour", model: "tide-large" },
  providers: [
    { provider: "harbour", label: "Harbour", credential: "ok" },
    { provider: "lighthouse", label: "Lighthouse", credential: "notRequired" },
    { provider: "pier", label: "Pier", credential: "missing" }
  ],
  checked: [{ provider: "harbour", model: "tide-large" }],
  list: (provider) =>
    Promise.resolve(
      provider === "harbour"
        ? { models: [{ id: "tide-large" }, { id: "gull-mini" }] }
        : { models: [], error: "connect ECONNREFUSED" }
    ),
  setDefault: vi.fn(() => Promise.resolve()),
  capabilityRegistry: new CapabilityRegistry(),
  ...over
});

const printed = (): string[] => {
  const lines: string[] = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => void lines.push(line));
  vi.spyOn(console, "error").mockImplementation((line: string) => void lines.push(line));
  return lines;
};

afterEach(() => vi.restoreAllMocks());

describe("mokun models", () => {
  it("lists every provider and names the ones it cannot ask", async () => {
    const lines = printed();
    expect(await runModelsListCommand(env())).toBe(0);
    expect(lines).toEqual([
      "Harbour (harbour)",
      "- tide-large [menu, default]",
      "- gull-mini",
      "Lighthouse (lighthouse): connect ECONNREFUSED",
      "Pier (pier): no API key or sign-in"
    ]);
  });

  it("says which model new chats start with", async () => {
    const lines = printed();
    await runModelsCurrentCommand(env());
    expect(lines).toEqual(["default: harbour/tide-large"]);
  });

  it("stores a known model with its provider and refuses an unknown one", async () => {
    const lines = printed();
    const setDefault = vi.fn(() => Promise.resolve());
    expect(await runModelsSetDefaultCommand(["gull-mini"], env({ setDefault }))).toBe(0);
    expect(setDefault).toHaveBeenCalledWith({ provider: "harbour", model: "gull-mini" });
    expect(await runModelsSetDefaultCommand(["kelp"], env({ setDefault }))).toBe(2);
    expect(setDefault).toHaveBeenCalledTimes(1);
    expect(lines.at(-1)).toContain("there is no model kelp");
  });
});
