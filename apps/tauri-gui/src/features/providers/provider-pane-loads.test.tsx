// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ProviderActions, ProviderSettingsActions } from "./provider-actions.js";
import type { ProviderEntry } from "./provider-catalog.js";
import { useProviderModels } from "./use-provider-models.js";
import { useProviderPaneData } from "./use-provider-pane-data.js";

afterEach(cleanup);

it("loads the pane once though its ports are rebuilt on every render", async () => {
  const list = vi.fn(async () => [{ id: "finch", name: "Finch" }] as unknown as ProviderEntry[]);
  const load = vi.fn(async () => ({ provider: "finch" }));
  const { result, rerender } = renderHook(() =>
    useProviderPaneData(
      { list } as unknown as ProviderActions,
      { load, save: vi.fn() } as unknown as ProviderSettingsActions,
      [],
      false
    )
  );
  await waitFor(() => expect(result.current.providers).toHaveLength(1));
  for (let pass = 0; pass < 5; pass += 1) rerender();
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(list).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledTimes(1);
});

it("asks for a provider's models once though the selected entry is a new object each time", async () => {
  const getModels = vi.fn(async () => ({ models: ["finch-large"] }));
  const { result, rerender } = renderHook(() =>
    useProviderModels({ getModels }, { id: "finch", isLocal: false, isActive: true })
  );
  await waitFor(() => expect(result.current.catalogFor("finch")).toEqual(["finch-large"]));
  for (let pass = 0; pass < 5; pass += 1) rerender();
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(getModels).toHaveBeenCalledTimes(1);
});

it("asks again when another provider is selected", async () => {
  const getModels = vi.fn(async () => ({ models: ["wren-small"] }));
  const { rerender } = renderHook(
    ({ id }) => useProviderModels({ getModels }, { id, isLocal: false, isActive: true }),
    { initialProps: { id: "finch" } }
  );
  await waitFor(() => expect(getModels).toHaveBeenCalledTimes(1));
  rerender({ id: "wren" });
  await waitFor(() => expect(getModels).toHaveBeenCalledTimes(2));
  expect(getModels).toHaveBeenLastCalledWith("wren");
});
