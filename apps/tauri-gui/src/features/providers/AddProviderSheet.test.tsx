// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AddProviderSheet } from "./AddProviderSheet.js";
import type { ProviderEntry } from "./provider-catalog.js";

const entry = (id: string, name: string): ProviderEntry => ({
  id,
  name,
  description: "",
  isLocal: false,
  requiresApiKey: true,
  defaultBaseUrl: "",
  isActive: false,
  keyedCredentials: true
});

describe("AddProviderSheet", () => {
  it("narrows the key providers to the typed name", async () => {
    render(
      <AddProviderSheet
        mode="light"
        discover={vi.fn().mockResolvedValue([])}
        connected={new Set()}
        keyProviders={[entry("alpha", "Alpha Cloud"), entry("beta", "Beta Models")]}
        plan={null}
        onClose={vi.fn()}
        onConnectServer={vi.fn()}
        onPickPlan={vi.fn()}
        onAddCustom={vi.fn()}
        onPickKeyProvider={vi.fn()}
      />
    );
    expect(screen.getByText("Alpha Cloud")).toBeTruthy();
    expect(screen.getByText("Beta Models")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search providers…" }), {
      target: { value: "beta" }
    });
    expect(screen.queryByText("Alpha Cloud")).toBeNull();
    expect(screen.getByText("Beta Models")).toBeTruthy();
    expect(screen.queryByText("Custom endpoint")).toBeNull();
  });
});
