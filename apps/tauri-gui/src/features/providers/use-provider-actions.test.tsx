// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ProviderEntry } from "./provider-catalog.js";
import { useProviderCommands } from "./use-provider-actions.js";

afterEach(cleanup);

const entry = (id: string) => ({ id, name: id }) as unknown as ProviderEntry;

it("says a failed check only about the provider it was for", async () => {
  const input = {
    actions: { getModels: vi.fn(async () => ({ models: [], error: "No answer" })) },
    settingsActions: {},
    credentialBridge: null,
    data: { reload: vi.fn() },
    models: { adopt: vi.fn() },
    announcer: { announce: vi.fn() },
    onChanged: vi.fn()
  } as unknown as Omit<Parameters<typeof useProviderCommands>[0], "selectedId">;
  const { result, rerender } = renderHook(
    ({ selectedId }) => useProviderCommands({ ...input, selectedId }),
    { initialProps: { selectedId: "finch" } }
  );
  act(() => result.current.check(entry("finch")));
  await waitFor(() => expect(result.current.checkError).toBe("No answer"));
  rerender({ selectedId: "wren" });
  expect(result.current.checkError).toBeNull();
  rerender({ selectedId: "finch" });
  expect(result.current.checkError).toBe("No answer");
});
