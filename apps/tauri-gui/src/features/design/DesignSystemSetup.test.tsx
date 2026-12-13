// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignSetup } from "../../app/use-design-setup.js";
import { EMPTY_DESIGN_SETUP } from "../../domain/design-setup.js";
import { DesignSystemSetup } from "./DesignSystemSetup.js";

function setup(overrides: Partial<DesignSetup> = {}): DesignSetup {
  return {
    open: true,
    form: { ...EMPTY_DESIGN_SETUP, githubUrls: ["https://github.com/acme/ui"] },
    repositoryDraft: "",
    websiteDraft: "",
    sources: [{ grantId: "g1", name: "brand.fig", kind: "fig" }],
    preparing: false,
    error: null,
    canContinue: false,
    start: vi.fn(),
    close: vi.fn(),
    setForm: vi.fn(),
    setRepositoryDraft: vi.fn(),
    addRepository: vi.fn(() => true),
    removeRepository: vi.fn(),
    setWebsiteDraft: vi.fn(),
    addWebsite: vi.fn(() => true),
    removeWebsite: vi.fn(),
    pick: vi.fn(),
    removeSource: vi.fn(),
    continueToGeneration: vi.fn(async () => undefined),
    linkRepository: vi.fn(async () => null),
    ...overrides
  };
}

describe("DesignSystemSetup", () => {
  it("lays out every source, waits for a name and picks through the native picker", () => {
    const state = setup();
    render(<DesignSystemSetup mode="light" setup={state} canPickFiles />);
    expect(screen.getByRole("heading", { name: "Set up your design system" })).toBeTruthy();
    expect(screen.getByText("https://github.com/acme/ui")).toBeTruthy();
    expect(screen.getByText("brand.fig")).toBeTruthy();
    const go = screen.getByRole("button", { name: /Continue to generation/ });
    expect((go as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Choose a folder…" }));
    expect(state.pick).toHaveBeenCalledWith("folder");
    fireEvent.click(screen.getByRole("button", { name: "Choose a .pptx or .potx file…" }));
    expect(state.pick).toHaveBeenCalledWith("office");
    fireEvent.change(screen.getByPlaceholderText("e.g. Mission Impastabowl"), {
      target: { value: "Acme" }
    });
    expect(state.setForm).toHaveBeenCalledWith({ name: "Acme" });
    fireEvent.click(screen.getByRole("button", { name: /Back/ }));
    expect(state.close).toHaveBeenCalled();
  });

  it("says what needs the desktop app and shows the runtime's refusal", () => {
    render(
      <DesignSystemSetup
        mode="dark"
        setup={setup({ canContinue: true, error: "Repository too large" })}
        canPickFiles={false}
      />
    );
    expect(screen.getAllByText("Needs the desktop app.")).toHaveLength(4);
    expect(screen.getByRole("alert").textContent).toContain("Repository too large");
  });

  it("leaves on Escape, continues on Cmd+Return and rests while the sources are read", () => {
    const state = setup({ canContinue: true });
    const { rerender } = render(<DesignSystemSetup mode="light" setup={state} canPickFiles />);
    const page = screen.getByRole("form", { name: "Set up your design system" });
    fireEvent.keyDown(page, { key: "Escape" });
    expect(state.close).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(page, { key: "Enter", metaKey: true });
    expect(state.continueToGeneration).toHaveBeenCalledTimes(1);
    rerender(<DesignSystemSetup mode="light" setup={setup({ preparing: true })} canPickFiles />);
    expect((screen.getByRole("button", { name: /Back/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Choose a folder…" }).matches(":disabled")).toBe(
      true
    );
  });

  it("lists websites beside the repositories and adds a typed one on Enter", () => {
    const state = setup({
      form: { ...EMPTY_DESIGN_SETUP, websiteUrls: ["https://acme.example/"] },
      websiteDraft: "brand.example"
    });
    render(<DesignSystemSetup mode="light" setup={state} canPickFiles />);
    expect(screen.getByText("Link a website")).toBeTruthy();
    expect(screen.getByText("https://acme.example/")).toBeTruthy();
    const field = screen.getByRole("textbox", { name: "Link a website" });
    fireEvent.change(field, { target: { value: "other.example" } });
    expect(state.setWebsiteDraft).toHaveBeenCalledWith("other.example");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(state.addWebsite).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Remove https://acme.example/" }));
    expect(state.removeWebsite).toHaveBeenCalledWith("https://acme.example/");
  });

  it("keeps the reading state visible, longer-running wording when a website is captured", () => {
    const withSite = setup({
      preparing: true,
      form: { ...EMPTY_DESIGN_SETUP, websiteUrls: ["https://acme.example/"] }
    });
    const { rerender } = render(<DesignSystemSetup mode="light" setup={withSite} canPickFiles />);
    expect(screen.getByRole("button", { name: /Reading your sources and websites/ })).toBeTruthy();
    rerender(<DesignSystemSetup mode="light" setup={setup({ preparing: true })} canPickFiles />);
    expect(screen.getByRole("button", { name: /Reading your sources…/ })).toBeTruthy();
  });
});
