// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { enabledModelsFrom, type SettingsRecord } from "./provider-settings-model.js";
import { useProviderSettingsEdits } from "./use-provider-settings-edits.js";

const finch = { provider: "openai", model: "finch" };
const wren = { provider: "openai", model: "wren" };

/** The pane read `shown`; the runtime holds `stored` by the time an edit is saved. */
function edits(shown: SettingsRecord | null, stored: SettingsRecord | null) {
  const pane = { record: shown };
  const save = vi.fn(async (_next: SettingsRecord) => {});
  const hook = renderHook(() =>
    useProviderSettingsEdits({
      settings: pane.record,
      latestSettings: () => pane.record,
      setSettings: (next) => {
        pane.record = next;
      },
      settingsActions: { load: async () => stored, save },
      onChanged: () => {}
    })
  );
  return { hook, pane, save };
}

describe("useProviderSettingsEdits", () => {
  it("applies an edit to the stored record, not to the pane's copy", async () => {
    const { hook, save } = edits(
      { theme: "light", enabledModels: [finch] },
      { theme: "dark", enabledModels: [finch, wren] }
    );
    act(() => hook.result.current.removeModel("openai", "finch"));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0]).toEqual({ theme: "dark", enabledModels: [wren] });
  });

  it("does not flip back a model another window switched on meanwhile", async () => {
    const { hook, save } = edits({ enabledModels: [] }, { enabledModels: [finch] });
    act(() => hook.result.current.toggleModel("openai", "finch"));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(enabledModelsFrom(save.mock.calls[0]![0])).toEqual([finch]);
  });

  it("saves nothing without the stored record and shows the old state again", async () => {
    const { hook, pane, save } = edits({ enabledModels: [finch] }, null);
    act(() => hook.result.current.toggleModel("openai", "finch"));
    expect(enabledModelsFrom(pane.record)).toEqual([]);
    await waitFor(() => expect(hook.result.current.saveError).toMatch(/settings record/));
    expect(save).not.toHaveBeenCalled();
    expect(enabledModelsFrom(pane.record)).toEqual([finch]);
  });
});
