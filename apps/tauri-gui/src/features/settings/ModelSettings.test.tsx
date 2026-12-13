// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ModelSettings } from "./ModelSettings.js";

function props(overrides: Partial<Parameters<typeof ModelSettings>[0]> = {}) {
  return {
    mode: "light" as const,
    activeModel: "qwen",
    availableModels: ["qwen", "llama"],
    pendingModel: null,
    error: null,
    onSelect: vi.fn(),
    providerHealth: "healthy",
    ...overrides
  };
}

describe("ModelSettings", () => {
  it("shows provider health, filters models, and selects one", () => {
    const onSelect = vi.fn();
    render(<ModelSettings {...props({ onSelect })} />);
    expect(screen.getByText("healthy")).toBeDefined();
    fireEvent.change(screen.getByLabelText("Filter models"), { target: { value: "lla" } });
    expect(screen.queryByText("qwen")).toBeNull();
    fireEvent.click(screen.getByText("llama"));
    expect(onSelect).toHaveBeenCalledWith("llama");
  });

  it("reports no matches for an unknown filter", () => {
    render(<ModelSettings {...props()} />);
    fireEvent.change(screen.getByLabelText("Filter models"), { target: { value: "zzz" } });
    expect(screen.getByText("No matching models")).toBeDefined();
  });
});
