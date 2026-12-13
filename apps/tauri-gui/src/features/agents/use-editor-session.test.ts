import { describe, expect, it } from "vitest";
import type { AgentTrigger } from "../../domain/agents.js";
import { withTrigger } from "./use-editor-session.js";

const daily: AgentTrigger = { kind: "schedule", every: "day", at: "08:00" };
const folder: AgentTrigger = { kind: "folder", path: "/data/in" };

describe("withTrigger", () => {
  it("appends a new trigger", () => {
    expect(withTrigger([daily], null, folder)).toEqual([daily, folder]);
  });

  it("replaces the trigger at the edited index", () => {
    expect(withTrigger([daily, folder], 0, { ...daily, at: "09:30" })).toEqual([
      { ...daily, at: "09:30" },
      folder
    ]);
  });
});
