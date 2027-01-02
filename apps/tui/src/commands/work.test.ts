import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import { settle, testHost } from "../test-support/host.js";
import type { ReaderPanel } from "../ui/reader.js";
import { workCommands } from "./work.js";

const command = (name: string) => workCommands.find((entry) => entry.name === name)!;

describe("/diff discard", () => {
  it("says that an untracked file is deleted", async () => {
    const files = [{ path: "new.ts", status: "??", isUntracked: true }];
    const host = testHost({ loadWorkspaceGitChanges: { files } });
    await command("diff").run(host.app, "");
    await settle();
    const { options } = host.top();
    options.keys![0]!.run(options.items[0]!, 0);
    expect(host.top().options.lead).toEqual(["new.ts is a new file and is deleted."]);
  });
});

describe("/usage", () => {
  async function usage(cost: object) {
    const totals = { promptTokens: 1200, completionTokens: 30, ...cost };
    const usageLedger = { thisSubmit: totals, session: totals };
    const host = testHost({}, { stream: { scalars: { usageLedger } } });
    await command("usage").run(host.app, "");
    return stripVTControlCharacters((host.top() as unknown as ReaderPanel).render(100).join("\n"));
  }

  it("tells a price, a provider that charges nothing and an unknown price apart", async () => {
    expect(await usage({ costUsd: 0.25, costEstimated: true })).toMatch(/Cost +≈ \$0\.25/);
    expect(await usage({ costUsd: 0 })).toMatch(
      /Cost +\$0\.00 +reported by the provider, as on a flat plan/
    );
    expect(await usage({})).toMatch(/Cost +not known/);
  });
});

describe("/subagents", () => {
  it("says that one is starting while its call is still written", async () => {
    const empty = async (phase: string) => {
      const steps = [{ id: "a", kind: "tool", label: "", toolName: "spawn_subagent", phase }];
      const liveTurn = { turnId: "t1", startedAt: 0, steps };
      const host = testHost({}, { stream: { messages: [], liveTurn, scalars: {} } });
      await command("subagents").run(host.app, "");
      return host.top().options.empty;
    };
    expect(await empty("running")).toBe("A sub-agent is starting");
    expect(await empty("completed")).toBe("No sub-agents in this chat");
  });
});

describe("/tasks", () => {
  const step = (id: string, phase: string, shellTaskId: string) => ({
    id,
    kind: "tool",
    label: "Shell",
    toolName: "shell_exec",
    command: `make ${id}`,
    phase,
    shellTaskId
  });
  const liveTurn = {
    turnId: "t1",
    startedAt: 0,
    steps: [step("tides", "running", "sh-1"), step("quay", "completed", "sh-2")]
  };
  const beside = [
    {
      taskId: "sh-3",
      command: "npm run dev",
      status: "killed",
      origin: "start",
      stoppedByUser: true
    }
  ];

  it("puts the command the answer waits for first and stops that one alone", async () => {
    const host = testHost(
      { listInspectorShellTasks: { tasks: beside } },
      { stream: { messages: [], liveTurn, scalars: {} } }
    );
    await command("tasks").run(host.app, "");
    const { items, keys } = host.top().options;
    expect(items.map(({ label, hint }) => [label, hint])).toEqual([
      ["make tides", "the answer waits for it"],
      ["npm run dev", "stopped by you · start"]
    ]);
    keys![0]!.run(items[0]!, 0);
    await settle();
    expect(host.calls.at(-1)).toEqual(["killInspectorShellTask", { taskId: "sh-1" }]);
  });
});
