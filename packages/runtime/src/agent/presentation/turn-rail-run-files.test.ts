/** The files a run changed are one list, also when messages were sent into it. */
import { describe, expect, it } from "vitest";

import type { TurnStepSnapshot } from "../../contracts/presentation-types.js";
import { AgentStore } from "../store/agent-store.js";
import { finalizeTurnPresentation } from "./build-turn-collapse-summary.js";
import { foldRunFiles } from "./turn-rail-owner.js";

const write = (path: string): TurnStepSnapshot =>
  ({
    id: `step_${path}`,
    kind: "tool",
    phase: "completed",
    icon: "write",
    toolName: "workspace_replace",
    targetPath: path,
    title: "Edited",
    summary: path,
    additions: 2,
    deletions: 1
  }) as TurnStepSnapshot;

const rail = (...paths: string[]) =>
  finalizeTurnPresentation({ turnId: "t", startedAt: 1, steps: paths.map(write) });

function answered(store: AgentStore, text: string, ...paths: string[]) {
  store.applyAssistantMessage(text);
  const assistantId = store.getState().messages.at(-1)!.id;
  return { assistantId, turnPresentation: rail(...paths) };
}

const files = (store: AgentStore) =>
  store
    .getState()
    .messages.filter((message) => message.turnPresentation)
    .map((message) => message.turnPresentation!.filesChanged?.files.map((file) => file.path));

describe("foldRunFiles", () => {
  it("names every file of the run on its last rail and none above it", () => {
    const store = new AgentStore();
    store.applyUserMessage("rename the beds", undefined, undefined, "run-beds");
    store.applySteeredUserMessage(
      "and the seeds",
      answered(store, "Beds first.", "beds.ts", "shared.ts")
    );
    const last = answered(store, "Both done.", "seeds.ts", "shared.ts");
    store.finishLiveTurnPresentation(last.assistantId, last.turnPresentation);
    store.setState((prev) => ({ ...prev, messages: foldRunFiles(prev.messages) }));

    expect(files(store)).toEqual([[], ["beds.ts", "shared.ts", "seeds.ts"]]);
    const summary = store.getState().messages.at(-1)!.turnPresentation!.filesChanged!;
    expect(summary.totalAdditions).toBe(8);
    expect(
      store
        .getState()
        .messages.filter((m) => m.continuesRun)
        .map((m) => m.text)
    ).toEqual(["and the seeds"]);
  });

  it("keeps two runs apart, also around a note to the idle chat", () => {
    const store = new AgentStore();
    store.applyUserMessage("rename the beds");
    const first = answered(store, "Done.", "beds.ts");
    store.finishLiveTurnPresentation(first.assistantId, first.turnPresentation);
    store.applySteeredUserMessage("for your information", undefined, undefined, false);
    const second = answered(store, "Noted.", "seeds.ts");
    store.finishLiveTurnPresentation(second.assistantId, second.turnPresentation);
    const { messages } = store.getState();
    expect(foldRunFiles(messages)).toBe(messages);
    expect(files(store)).toEqual([["beds.ts"], ["seeds.ts"]]);
  });
});
