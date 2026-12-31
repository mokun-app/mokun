import { describe, expect, it } from "vitest";

import type { TurnStepSnapshot } from "../../contracts/presentation-types.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { withRunNetChanges } from "./turn-rail-owner.js";
import { withFilesChanged } from "./turn-presentation-rail-backfill.js";

const write = (id: string, targetPath: string, additions: number, toolName = "workspace_create") =>
  ({
    id,
    kind: "tool",
    phase: "completed",
    icon: "write",
    title: "",
    summary: "",
    startedAt: 0,
    toolName,
    targetPath,
    additions,
    deletions: 0
  }) as unknown as TurnStepSnapshot;

function run(steps: TurnStepSnapshot[]): StoreMessage[] {
  const row = { agentId: "main", createdAt: 0 };
  return [
    { ...row, id: "u1", role: "user", text: "write it", checkpointRunId: "run-1" },
    {
      ...row,
      id: "a1",
      role: "assistant",
      text: "Done.",
      turnPresentation: withFilesChanged({ turnId: "t1", steps, startedAt: 0 } as never)
    }
  ] as unknown as StoreMessage[];
}

const listed = (messages: StoreMessage[]) =>
  messages
    .at(-1)!
    .turnPresentation!.filesChanged!.files.map((file) => [
      file.path,
      file.additions,
      file.deletions
    ]);

describe("the files of a finished run", () => {
  it("are those the run left on disk: no scratch that came and went, and a command's too", () => {
    const messages = run([
      write("s1", "docs/guide.md", 400),
      write("s2", "docs/guide.md", 209),
      write("s3", "src/scratch.test.ts", 81)
    ]);
    const settled = withRunNetChanges(messages, (runId, paths) => {
      expect([runId, paths]).toEqual(["run-1", ["docs/guide.md", "src/scratch.test.ts"]]);
      return {
        named: [
          { path: "docs/guide.md", additions: 1540, deletions: 0 },
          { path: "src/scratch.test.ts", unchanged: true }
        ],
        others: [
          { path: "package.json", additions: 1, deletions: 0 },
          { path: ".mokun/tmp/ab12/probe.txt", additions: 1, deletions: 0 }
        ]
      };
    });
    expect(listed(settled)).toEqual([
      ["docs/guide.md", 1540, 0],
      ["package.json", 1, 0]
    ]);
    expect(settled.at(-1)!.turnPresentation!.filesChanged).toMatchObject({ totalAdditions: 1541 });
  });

  it("keep the steps' word where the run recorded nothing, and count no lines of a rendered file", () => {
    const messages = run([write("s1", "talk.pptx", 0, "create_presentation")]);
    expect(withRunNetChanges(messages, () => undefined)).toBe(messages);
    const net = { named: [{ path: "talk.pptx", additions: 90, deletions: 4 }], others: [] };
    expect(listed(withRunNetChanges(messages, () => net))).toEqual([["talk.pptx", 0, 0]]);
  });
});
