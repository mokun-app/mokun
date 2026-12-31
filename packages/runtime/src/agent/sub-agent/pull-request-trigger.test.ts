import { describe, expect, it } from "vitest";

import { describeTrigger } from "../agent-runs/trigger-summary.js";
import { parseTriggers } from "./agent-definition-fields.js";

function parse(entry: unknown) {
  const problems: string[] = [];
  return { triggers: parseTriggers([entry], (message) => problems.push(message)), problems };
}

describe("pull request trigger", () => {
  it("reads a list of occasions in one order, and a single one without a list", () => {
    const listed = parse({ kind: "pull_request", on: ["commented", "opened"], mine: true });
    expect(listed.triggers).toEqual([
      { kind: "pull_request", on: ["opened", "commented"], mine: true }
    ]);
    expect(parse({ kind: "pull_request", on: "check_failed", mine: false }).triggers).toEqual([
      { kind: "pull_request", on: ["check_failed"] }
    ]);
  });

  it("drops an entry without a known occasion, or with one it does not know", () => {
    for (const on of [undefined, [], ["merged"], ["opened", "merged"]]) {
      const { triggers, problems } = parse({ kind: "pull_request", on });
      expect(triggers).toEqual([]);
      expect(problems).toHaveLength(1);
    }
  });

  it("reads as one line", () => {
    const trigger = {
      kind: "pull_request" as const,
      on: ["opened" as const, "check_failed" as const],
      mine: true
    };
    expect(describeTrigger(trigger, "en")).toBe("Pull request: opened, check failed (only mine)");
    expect(describeTrigger(trigger, "de")).toContain("geöffnet, Check fehlgeschlagen");
  });
});
