import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyLibrary } from "../test/fixtures/local-models.js";
import { localModelActionsFor } from "./local-model-ipc-actions.js";

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: native.invoke }));
beforeEach(() => native.invoke.mockReset());

type Store = Parameters<typeof localModelActionsFor>[0];
const getSnapshot = () => ({ stream: { connectionId: "c1" } });

function actionsWith(result: unknown) {
  const executeRaw = vi.fn(async (_method: string, _params?: unknown) => ({ kind: "ok", result }));
  return {
    executeRaw,
    actions: localModelActionsFor({ executeRaw, getSnapshot } as unknown as Store)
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
    const actions = localModelActionsFor({ executeRaw, getSnapshot } as unknown as Store);
    await expect(actions.search("heron")).rejects.toThrow("Connection lost");
  });

  it("hands a picked folder over as its grant, never as a path of its own", async () => {
    const { actions, executeRaw } = actionsWith(null);
    native.invoke.mockResolvedValueOnce({ grantId: "g1", name: "models" });
    expect(await actions.pickFolder("search")).toBe("g1");
    native.invoke.mockResolvedValueOnce({ result: { success: false, code: "too-wide" } });
    await expect(actions.takeFolder("g1", "search")).rejects.toMatchObject({ code: "too-wide" });
    expect(native.invoke).toHaveBeenLastCalledWith("use_model_folder_from_grant", {
      connectionId: "c1",
      grantId: "g1",
      usage: "search"
    });
    native.invoke.mockResolvedValueOnce({ result: { success: true } });
    await actions.useFolder("/data/models", "none");
    expect(native.invoke).toHaveBeenLastCalledWith("use_listed_model_folder", {
      connectionId: "c1",
      path: "/data/models",
      usage: "none"
    });
    expect(executeRaw).not.toHaveBeenCalled();
  });
});
