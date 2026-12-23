import { describe, expect, it, vi } from "vitest";
import type { RuntimePort } from "../application/project-port.js";
import { emptyLibrary } from "../test/fixtures/local-models.js";
import { localModelActionsFor } from "./local-model-ipc-actions.js";

function actionsWith(result: unknown) {
  const executeRaw = vi.fn(async (_method: string, _params?: unknown) => ({ kind: "ok", result }));
  return {
    executeRaw,
    actions: localModelActionsFor({ executeRaw } as unknown as RuntimePort)
  };
}

describe("localModelActionsFor", () => {
  it("unwraps an answer and names the download by its id", async () => {
    const { actions, executeRaw } = actionsWith({ success: true, library: emptyLibrary });
    expect(await actions.library()).toEqual(emptyLibrary);
    await actions.changeDownload("pause", "acme/heron:Q6_K");
    expect(executeRaw).toHaveBeenLastCalledWith("pauseLocalDownload", { id: "acme/heron:Q6_K" });
  });

  it("turns a refusal into its own sentence", async () => {
    const { actions } = actionsWith({ success: false, code: "busy" });
    await expect(actions.remove("m")).rejects.toMatchObject({
      name: "LocalModelsRefusal",
      code: "busy"
    });
  });

  it("does not show a code it does not know", async () => {
    const { actions } = actionsWith({ success: false, code: "E_INTERNAL_42" });
    await expect(actions.unload()).rejects.toThrow(/^(?!.*E_INTERNAL)/);
  });

  it("passes on why the runtime could not be reached", async () => {
    const executeRaw = vi.fn(async () => ({ kind: "failed", message: "Connection lost" }));
    const actions = localModelActionsFor({ executeRaw } as unknown as RuntimePort);
    await expect(actions.search("heron")).rejects.toThrow("Connection lost");
  });
});
