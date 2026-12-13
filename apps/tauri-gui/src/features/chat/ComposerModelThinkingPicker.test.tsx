// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ComposerModelThinkingPicker } from "./ComposerModelThinkingPicker.js";
import { ProviderWarningProvider } from "./provider-warning.js";

/** Phosphor `warning` codepoint (`PhosphorGlyph` UI glyph table). */
const WARNING_GLYPH = "";

const CHIP = { name: "Model and thinking" };
const LEVELS = [
  { id: "off", label: "Off" },
  { id: "auto", label: "Auto" },
  { id: "deep", label: "Deep" }
];

describe("ComposerModelThinkingPicker", () => {
  it("passes the selected provider together with the model", () => {
    const onSelectModel = vi.fn();
    render(
      <ComposerModelThinkingPicker
        mode="light"
        activeModel="m1"
        activeProvider="openai"
        modelOptions={[
          { provider: "openai", model: "m1" },
          { provider: "lmstudio", model: "m1" }
        ]}
        onSelectModel={onSelectModel}
      />
    );

    fireEvent.click(screen.getByRole("button", CHIP));
    fireEvent.click(screen.getByRole("option", { name: "lmstudio · m1" }));

    expect(onSelectModel).toHaveBeenCalledWith("m1", "lmstudio");
    // Choosing a model closes the popover.
    expect(screen.queryByRole("dialog", CHIP)).toBeNull();
  });

  it("offers Manage models when onOpenProviders is set", () => {
    const onOpenProviders = vi.fn();
    render(
      <ComposerModelThinkingPicker
        mode="light"
        activeModel="m1"
        activeProvider="openai"
        modelOptions={[{ provider: "openai", model: "m1" }]}
        onSelectModel={vi.fn()}
        onOpenProviders={onOpenProviders}
      />
    );
    fireEvent.click(screen.getByRole("button", CHIP));
    fireEvent.click(screen.getByText("Manage models…"));
    expect(onOpenProviders).toHaveBeenCalledOnce();
  });

  it("is the model picker alone without a thinking choice", () => {
    render(
      <ComposerModelThinkingPicker
        mode="light"
        activeModel="m1"
        modelOptions={[{ provider: "", model: "m1" }]}
        onSelectModel={vi.fn()}
      />
    );
    expect(screen.getByRole("button", CHIP).textContent).not.toContain("Auto");
    fireEvent.click(screen.getByRole("button", CHIP));
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("puts the thinking levels above the models in one popover", () => {
    const onSelect = vi.fn();
    const onSelectModel = vi.fn();
    render(
      <ComposerModelThinkingPicker
        mode="light"
        activeModel="m1"
        modelOptions={[{ provider: "", model: "m1" }]}
        onSelectModel={onSelectModel}
        thinking={{ variants: LEVELS, mode: "auto", onSelect }}
      />
    );
    const chip = screen.getByRole("button", CHIP);
    expect(chip.textContent).toContain("m1");
    // Text only: the Phosphor private-use glyphs (caret) are stripped, no level icon remains.
    expect(chip.textContent?.replace(/\p{Co}/gu, "")).toBe("m1·Auto");
    expect(chip.querySelector("[data-thinking-fixed]")).toBeNull();
    fireEvent.click(chip);
    const levels = screen.getByRole("radiogroup", { name: "Thinking level" });
    const dialog = screen.getByRole("dialog", CHIP);
    expect(levels.compareDocumentPosition(screen.getByRole("option", { name: "m1" }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(dialog.contains(levels)).toBe(true);
    expect(screen.getByRole("radio", { name: "Auto" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Deep" }));
    expect(onSelect).toHaveBeenCalledWith("deep");
    // Thinking stays open so the model can follow; the model pick closes.
    fireEvent.click(screen.getByRole("option", { name: "m1" }));
    expect(onSelectModel).toHaveBeenCalledWith("m1", undefined);
  });

  it("reads Fixed and explains it when the model exposes no thinking control", () => {
    render(
      <ComposerModelThinkingPicker
        mode="light"
        activeModel="m1"
        modelOptions={[{ provider: "", model: "m1" }]}
        onSelectModel={vi.fn()}
        thinking={{ variants: [], mode: null }}
      />
    );
    const chip = screen.getByRole("button", CHIP);
    // No levels declared yet: the chip still reads the default level.
    expect(chip.textContent).toContain("On");
    expect(chip.querySelector("[data-thinking-fixed]")?.textContent).toBe("On");
    fireEvent.click(chip);
    expect(screen.getByText("This model does not expose a thinking control.")).toBeDefined();
  });

  it("marks the chip with the provider warning as its tooltip", () => {
    render(
      <ProviderWarningProvider warning="Default provider lmstudio is unreachable: connection refused">
        <ComposerModelThinkingPicker
          mode="light"
          activeModel="m1"
          activeProvider="lmstudio"
          onSelectModel={vi.fn()}
        />
      </ProviderWarningProvider>
    );
    const chip = screen.getByRole("button", CHIP);
    expect(chip.getAttribute("title")).toBe(
      "Default provider lmstudio is unreachable: connection refused"
    );
    expect(chip.textContent).toContain(WARNING_GLYPH);
    fireEvent.click(chip);
    expect(screen.getByRole("note").textContent).toContain("unreachable");
  });

  it("shows the plain model tooltip and no warning mark when the provider is reachable", () => {
    render(
      <ComposerModelThinkingPicker
        mode="light"
        activeModel="m1"
        activeProvider="lmstudio"
        onSelectModel={vi.fn()}
      />
    );
    const chip = screen.getByRole("button", CHIP);
    expect(chip.getAttribute("title")).not.toContain("unreachable");
    expect(chip.textContent).not.toContain(WARNING_GLYPH);
  });
});
