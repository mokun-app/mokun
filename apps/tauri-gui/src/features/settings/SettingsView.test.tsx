// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AppearanceSettings } from "./AppearanceSettings.js";
import { ModelSettings } from "./ModelSettings.js";
import { SettingsView } from "./SettingsView.js";
import { customizePanes } from "../../application/shell-modal.js";
import {
  appLanding,
  projectLanding,
  type SettingsLanding
} from "../../application/settings-destination.js";

const categories = [
  { id: "providers", label: "Providers", glyph: "globe", searchTerms: ["api key"] },
  { id: "appearance", label: "Appearance", glyph: "paint-brush-broad", searchTerms: ["theme"] },
  {
    id: "shell",
    label: "Shell & security",
    glyph: "shield-check",
    searchTerms: ["sandbox", "hooks"]
  },
  { id: "backup", label: "Backup", glyph: "archive", searchTerms: ["zip", "restore"] }
];

const sections = {
  providers: <div>providers-section</div>,
  appearance: <div>appearance-section</div>,
  shell: <div>allowed-commands-section</div>,
  backup: <div>backup-section</div>
};

const project = (name: string | null, surface: "code" | "chat" = "code") => ({
  name,
  panes: customizePanes(surface),
  content: {
    memory: { settings: <div>memory-settings</div>, resource: <div>memory-list</div> },
    index: { settings: <div>index-settings</div> },
    security: { settings: <div>project-sandbox-section</div> }
  }
});

function view(overrides: Partial<Parameters<typeof SettingsView>[0]> = {}) {
  return (
    <SettingsView
      mode="light"
      categories={categories}
      landing={appLanding("appearance")}
      onLand={() => {}}
      query=""
      onQueryChange={() => {}}
      sections={sections}
      project={project("Atlas")}
      onClose={() => {}}
      {...overrides}
    />
  );
}

describe("SettingsView", () => {
  it("shows one pane with its title and its one-line description", () => {
    const onLand = vi.fn();
    render(view({ onLand }));
    expect(screen.getByText("appearance-section")).toBeDefined();
    expect(screen.queryByText("backup-section")).toBeNull();
    expect(screen.getByRole("heading", { name: "Appearance" })).toBeDefined();
    expect(screen.getByText("How chats look and how answers appear.")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Backup" }));
    expect(onLand).toHaveBeenCalledWith(appLanding("backup"));
  });

  it("lists the open project's panes under a group named for it, without the paired pane", () => {
    const onLand = vi.fn();
    render(view({ onLand }));
    expect(screen.getByText("This project · Atlas")).toBeDefined();
    for (const title of ["Memory", "Index", "Sub-Agents", "Connectors", "Skills", "DocSync"]) {
      expect(screen.getByRole("button", { name: title })).toBeDefined();
    }
    // Shell & security is the app category's second segment, so it has one row only.
    expect(screen.getAllByRole("button", { name: "Shell & security" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Memory" }));
    expect(onLand).toHaveBeenCalledWith(projectLanding("memory"));
  });

  it("shows a project pane with its list below the settings and the project in the subtitle", () => {
    render(view({ landing: projectLanding("memory") }));
    expect(screen.getByRole("heading", { name: "Memory" })).toBeDefined();
    expect(screen.getByText(/Only for Atlas\./)).toBeDefined();
    expect(screen.getByText("memory-settings")).toBeDefined();
    expect(screen.getByText("memory-list")).toBeDefined();
    expect(screen.queryByText("appearance-section")).toBeNull();
  });

  it("keeps the group's heading with one line while no project is open", () => {
    render(view({ project: project(null), landing: projectLanding("memory") }));
    expect(screen.getByText("This project")).toBeDefined();
    expect(screen.getAllByText("Open a project to see its settings.").length).toBeGreaterThan(0);
    expect(screen.queryByText("memory-settings")).toBeNull();
  });

  it("switches a paired category between All projects and This project", () => {
    const onLand = vi.fn();
    const shell: SettingsLanding = appLanding("shell");
    const { rerender } = render(view({ landing: shell, onLand }));
    expect(screen.getByText("allowed-commands-section")).toBeDefined();
    expect(screen.queryByText("project-sandbox-section")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Only for Atlas." }));
    expect(onLand).toHaveBeenCalledWith({ ...shell, scope: "thisProject" });
    rerender(view({ landing: projectLanding("security"), onLand }));
    expect(screen.getByText("project-sandbox-section")).toBeDefined();
    expect(screen.queryByText("allowed-commands-section")).toBeNull();
    expect(
      screen.getByRole("radio", { name: "Only for Atlas." }).getAttribute("aria-checked")
    ).toBe("true");
    // Other categories carry no switch.
    rerender(view({ onLand }));
    expect(screen.queryByRole("radiogroup", { name: "Applies to" })).toBeNull();
  });

  it("offers the segment only where the surface has the project pane", () => {
    render(view({ landing: appLanding("shell"), project: project("Atlas", "chat") }));
    expect(screen.getByText("allowed-commands-section")).toBeDefined();
    expect(screen.queryByRole("radiogroup", { name: "Applies to" })).toBeNull();
  });

  it("lists matching rows, stacks matching panes and project hits under the group", () => {
    const onQuery = vi.fn();
    render(view({ query: "restore", onQueryChange: onQuery }));
    expect(screen.getByRole("heading", { name: "Search results" })).toBeDefined();
    expect(screen.getByText("backup-section")).toBeDefined();
    expect(screen.queryByText("appearance-section")).toBeNull();
    expect(screen.getByText("Export Mokun data")).toBeDefined();
    fireEvent.change(screen.getByLabelText("Search settings"), { target: { value: "x" } });
    expect(onQuery).toHaveBeenCalledWith("x");
  });

  it("lands a project hit on its pane and clears the query", () => {
    const onLand = vi.fn();
    const onQuery = vi.fn();
    render(view({ query: "reranker", onLand, onQueryChange: onQuery }));
    expect(screen.getAllByText("This project · Atlas").length).toBeGreaterThan(0);
    expect(screen.getByText("This project › Index")).toBeDefined();
    fireEvent.click(screen.getByText("Sharper search everywhere"));
    expect(onQuery).toHaveBeenCalledWith("");
    expect(onLand).toHaveBeenCalledWith(projectLanding("index"));
  });

  it("lists only the panes with a hit while searching, and a paired hit marks its category", () => {
    const onLand = vi.fn();
    render(view({ query: "hooks", onLand }));
    expect(screen.queryByRole("button", { name: "Memory" })).toBeNull();
    fireEvent.click(screen.getByText("Project hooks"));
    expect(onLand).toHaveBeenCalledWith(projectLanding("security"));
  });

  it("renders a full-bleed pane without the stacked scroll, and a link in search", () => {
    const onLand = vi.fn();
    const onQuery = vi.fn();
    const { rerender } = render(
      view({ landing: appLanding("providers"), fullBleed: ["providers"] })
    );
    expect(screen.getByText("providers-section")).toBeDefined();
    rerender(
      view({
        query: "api key",
        fullBleed: ["providers"],
        onLand,
        onQueryChange: onQuery
      })
    );
    expect(screen.queryByText("providers-section")).toBeNull();
    fireEvent.click(screen.getByText("Open Providers"));
    expect(onQuery).toHaveBeenCalledWith("");
    expect(onLand).toHaveBeenCalledWith(appLanding("providers"));
  });

  it("closes from the ✕ button", () => {
    const onClose = vi.fn();
    render(view({ onClose }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("selects models with pending and error states", () => {
    const onSelect = vi.fn();
    render(
      <ModelSettings
        mode="dark"
        activeModel="m1"
        availableModels={["m1", "m2"]}
        pendingModel="m2"
        error="denied"
        onSelect={onSelect}
      />
    );
    expect(screen.getByRole("alert").textContent).toContain("denied");
    expect(screen.getByText("Switching…")).toBeDefined();
    fireEvent.click(screen.getByText("m1"));
    expect(onSelect).toHaveBeenCalledWith("m1");
  });

  it("reports no models and switches theme", () => {
    const onTheme = vi.fn();
    render(
      <ModelSettings
        mode="light"
        activeModel={null}
        availableModels={[]}
        pendingModel={null}
        error={null}
        onSelect={() => {}}
      />
    );
    expect(screen.getByText("No models available")).toBeDefined();
    render(<AppearanceSettings mode="light" themePreference="light" onSelectTheme={onTheme} />);
    expect(screen.getByRole("radio", { name: "Dark" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(onTheme).toHaveBeenCalledWith("dark");
  });
});
