// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DesignSystemImportOutcome } from "../domain/design-import-notes.js";
import { useDesignSystemImport } from "./use-design-system-import.js";
import type { DesignSystemImportPort } from "./use-design-tab.js";

function setup(outcome: DesignSystemImportOutcome, projectOpen = false) {
  const port: DesignSystemImportPort = {
    pick: async () => ({ grantId: "g1", name: "Northwind.potx", directory: false }),
    run: async () => outcome
  };
  const setError = vi.fn();
  const reloadPack = vi.fn(async () => undefined);
  const hook = renderHook(() =>
    useDesignSystemImport({
      designSystemImport: port,
      connectionId: "c1",
      reloadPack,
      setError,
      projectOpen: () => projectOpen
    })
  );
  return { hook, setError, reloadPack };
}

const NOTES = [{ code: "vector_pictures", text: "Vector pictures stay assets." }];

describe("useDesignSystemImport", () => {
  it("keeps the runtime's notes beside the new system until they are dismissed", async () => {
    const { hook, reloadPack } = setup({
      success: true,
      systemId: "northwind",
      title: "Northwind",
      warnings: NOTES
    });
    let id: string | null = null;
    await act(async () => {
      id = await hook.result.current.importDesignSystem(false);
    });
    expect(id).toBe("northwind");
    expect(reloadPack).toHaveBeenCalled();
    expect(hook.result.current.importNotes).toEqual({
      systemId: "northwind",
      title: "Northwind",
      warnings: NOTES
    });
    act(() => hook.result.current.dismissImportNotes());
    expect(hook.result.current.importNotes).toBeNull();
  });

  it("tells nothing for a clean import and clears the notes of the one before", async () => {
    const { hook } = setup({ success: true, systemId: "plain", title: "Plain", warnings: [] });
    await act(async () => {
      await hook.result.current.importDesignSystem(true);
    });
    expect(hook.result.current.importNotes).toBeNull();
  });

  it("puts the notes on the open design's line when a design is open", async () => {
    const { hook, setError } = setup(
      { success: true, systemId: "northwind", title: "Northwind", warnings: NOTES },
      true
    );
    await act(async () => {
      await hook.result.current.importDesignSystem(false);
    });
    expect(hook.result.current.importNotes).toBeNull();
    expect(setError).toHaveBeenLastCalledWith(
      "“Northwind” was imported. Vector pictures stay assets."
    );
  });

  it("names a refused import with the runtime's reason and shows no notes", async () => {
    const { hook, setError } = setup({ success: false, error: "No design system found" });
    let id: string | null = "x";
    await act(async () => {
      id = await hook.result.current.importDesignSystem(false);
    });
    expect(id).toBeNull();
    expect(hook.result.current.importNotes).toBeNull();
    expect(setError).toHaveBeenLastCalledWith(expect.stringContaining("No design system found"));
  });
});
