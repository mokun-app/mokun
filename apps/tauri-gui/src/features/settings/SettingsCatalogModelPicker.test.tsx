// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SubAgentModelRow, effectiveRoleLabel } from "./SettingsCatalogModelPicker.js";

const base = {
  provider: "lmstudio",
  defaultModel: "qwen3.6-35b",
  enabledModels: [
    { provider: "lmstudio", model: "qwen3.6-35b" },
    { provider: "openrouter", model: "vendor/small" }
  ],
  subAgentProvider: "",
  subAgentModel: ""
};

const providers = async () => [
  { id: "lmstudio", name: "LM Studio" },
  { id: "openrouter", name: "OpenRouter" }
];

describe("SubAgentModelRow", () => {
  it("offers the composer catalog and writes provider + model in one update", async () => {
    const update = vi.fn();
    render(
      <SubAgentModelRow mode="light" settings={base} update={update} loadProviders={providers} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Sub-agent model" }));
    await waitFor(() => expect(screen.getByText("OpenRouter")).toBeDefined());
    expect(
      screen.getByRole("option", { name: "Same as chat qwen3.6-35b" }).getAttribute("aria-selected")
    ).toBe("true");
    fireEvent.click(screen.getByRole("option", { name: "openrouter · vendor/small" }));
    expect(update).toHaveBeenCalledWith({
      subAgentProvider: "openrouter",
      subAgentModel: "vendor/small"
    });
  });

  it("clears both keys on Same as chat and keeps an unlisted pick visible", () => {
    const update = vi.fn();
    const onManageModels = vi.fn();
    render(
      <SubAgentModelRow
        mode="light"
        settings={{ ...base, subAgentProvider: "ollama", subAgentModel: "gone:7b" }}
        update={update}
        loadProviders={providers}
        onManageModels={onManageModels}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Sub-agent model" }));
    expect(screen.getByText(/not checked in Providers/)).toBeDefined();
    fireEvent.click(screen.getByText("Same as chat"));
    expect(update).toHaveBeenCalledWith({ subAgentProvider: "", subAgentModel: "" });
    fireEvent.click(screen.getByRole("button", { name: "Sub-agent model" }));
    fireEvent.click(screen.getByText("Manage models…"));
    expect(onManageModels).toHaveBeenCalled();
  });
});

describe("effectiveRoleLabel", () => {
  it("names the model a role runs on", () => {
    const label = (id: string) => id;
    expect(
      effectiveRoleLabel({
        provider: "",
        model: "",
        defaultProvider: "lmstudio",
        defaultModel: "q",
        label
      })
    ).toBe("lmstudio · q");
    expect(
      effectiveRoleLabel({
        provider: "openrouter",
        model: "",
        defaultProvider: "lmstudio",
        defaultModel: "q",
        label
      })
    ).toBe("openrouter · model required");
  });
});
