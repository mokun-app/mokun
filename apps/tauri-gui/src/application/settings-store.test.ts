import { describe, expect, it } from "vitest";
import {
  INITIAL_SETTINGS,
  modelSubmitFailed,
  modelSubmitStarted,
  settingsModelsSynced
} from "./settings-store.js";

describe("settings-store", () => {
  it("adopts snapshot models and clears pending state", () => {
    let state = modelSubmitStarted(INITIAL_SETTINGS, "m2");
    expect(state.pendingModel).toBe("m2");
    state = settingsModelsSynced(state, { activeModel: "m2", availableModels: ["m1", "m2"] });
    expect(state).toEqual({
      activeModel: "m2",
      availableModels: ["m1", "m2"],
      pendingModel: null,
      modelError: null
    });
  });

  it("returns identical references on no-op syncs and repeats", () => {
    const synced = settingsModelsSynced(INITIAL_SETTINGS, {
      activeModel: "m1",
      availableModels: ["m1"]
    });
    expect(settingsModelsSynced(synced, { activeModel: "m1", availableModels: ["m1"] })).toBe(
      synced
    );
    expect(modelSubmitStarted(synced, "")).toBe(synced);
  });

  it("records failures and replaces them on retry", () => {
    let state = modelSubmitStarted(INITIAL_SETTINGS, "m9");
    state = modelSubmitFailed(state, "denied");
    expect(state).toEqual({
      activeModel: null,
      availableModels: [],
      pendingModel: null,
      modelError: "denied"
    });
    state = modelSubmitStarted(state, "m9");
    expect(state.modelError).toBeNull();
    expect(state.pendingModel).toBe("m9");
  });

  it("filters non-string model entries", () => {
    const state = settingsModelsSynced(INITIAL_SETTINGS, {
      activeModel: "m1",
      availableModels: ["m1", 42 as unknown as string]
    });
    expect(state.availableModels).toEqual(["m1"]);
  });
});
