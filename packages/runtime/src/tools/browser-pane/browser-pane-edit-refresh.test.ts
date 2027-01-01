import { utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { AgentStore } from "../../agent/store/agent-store.js";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import { refreshPageAfterRuns } from "./browser-pane-edit-refresh.js";

vi.mock("./browser-pane-dev-origins.js", async (original) => ({
  ...(await original<typeof import("./browser-pane-dev-origins.js")>()),
  devServerOriginsOfSession: () => ["http://loopback:8099"]
}));

/** One run over a page at `url`; answers the edit times the pane was asked to show. */
async function editsShown(url: string, work: (root: string, files: CheckpointManager) => void) {
  const root = makeTempDirSync("mokun-edit-refresh-");
  const checkpoints = new CheckpointManager(root, "chat-a");
  const store = new AgentStore();
  const refreshAfterEdit = vi.fn(async (_editedAt: number) => undefined);
  const stop = refreshPageAfterRuns({
    sessionId: "chat-a",
    store,
    pane: { isOpen: () => true, state: () => ({ url }), refreshAfterEdit },
    checkpoints: () => checkpoints
  });
  const generating = (on: boolean) => store.setState((prev) => ({ ...prev, generating: on }));
  checkpoints.beginRun("agent");
  generating(true);
  work(root, checkpoints);
  expect(refreshAfterEdit).not.toHaveBeenCalled();
  generating(false);
  await Promise.resolve();
  stop();
  return refreshAfterEdit.mock.calls.map(([editedAt]) => editedAt);
}

describe("the end of a run", () => {
  const edit = (root: string, files: CheckpointManager) => {
    const file = path.join(root, "style.css");
    files.recordBeforeWrite("style.css");
    writeFileSync(file, "b{}");
    utimesSync(file, 2_000, 2_000);
  };

  it("has the project's page show what the run changed last", async () => {
    expect(await editsShown("http://127.0.0.1:8099/", edit)).toEqual([2_000_000]);
  });

  it("leaves the page alone after a run that changed no file, and another site always", async () => {
    expect(await editsShown("http://127.0.0.1:8099/", () => undefined)).toEqual([]);
    expect(await editsShown("https://example.com/", edit)).toEqual([]);
  });
});
