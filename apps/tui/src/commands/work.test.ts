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
