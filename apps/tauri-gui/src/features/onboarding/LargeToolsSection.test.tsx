// @vitest-environment jsdom
import type { SettingsRecordPort } from "../settings/save-settings-patch.js";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { JSX } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActiveToolCatalogView } from "../../domain/active-tools.js";
import { uiText } from "../../i18n/ui-text.js";
import { LargeToolsSection } from "./LargeToolsSection.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import { useLargeTools } from "./use-large-tools.js";

afterEach(cleanup);

const catalog: ActiveToolCatalogView = {
  groups: [
    {
      id: "web",
      label: "Web",
      tools: [{ name: "web_search", tokens: 500, defaultDeferred: false, active: true }]
    }
  ],
  onboarding: [
    {
      id: "presentations",
      label: "PowerPoint",
      tools: [
        { name: "make_slides", tokens: 1800, defaultDeferred: false, active: true },
        { name: "edit_slides", tokens: 600, defaultDeferred: false, active: true }
      ]
    }
  ]
};

function Harness({ deps }: { deps: OnboardingDeps }): JSX.Element {
  const tools = useLargeTools(deps, true);
  return (
    <>
      <LargeToolsSection mode="light" tools={tools} />
      <output aria-label="off">{tools.off}</output>
      <output aria-label="changed">{String(tools.changed)}</output>
    </>
  );
}

/** A catalog whose `active` follows what `save` stored last, as the runtime's does. */
function following(
  base: ActiveToolCatalogView,
  stored: () => Record<string, unknown>
): OnboardingDeps["loadToolCatalog"] {
  return async () => {
    const off = (stored().chatDisabledTools ?? []) as string[];
    const on = (stored().chatEnabledTools ?? []) as string[];
    return {
      ...base,
      onboarding: base.onboarding.map((group) => ({
        ...group,
        tools: group.tools.map((tool) => ({
          ...tool,
          active: on.includes(tool.name) || (tool.active && !off.includes(tool.name))
        }))
      }))
    };
  };
}

function depsWith(save: SettingsRecordPort["save"]): OnboardingDeps {
  let record: Record<string, unknown> = { themeId: "system" };
  const stored: SettingsRecordPort["save"] = (next, patch) =>
    save(next, patch).then(() => {
      record = next;
    });
  return {
    loadToolCatalog: following(catalog, () => record),
    settings: { load: async () => record, save: stored }
  } as unknown as OnboardingDeps;
}

describe("LargeToolsSection", () => {
  it("shows the runtime's onboarding choices, not the catalog groups", async () => {
    render(<Harness deps={depsWith(async () => undefined)} />);
    expect(await screen.findByRole("switch", { name: "PowerPoint" })).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "Web" })).toBeNull();
    expect(screen.getByText(uiText("onboarding.connect.tools"))).toBeTruthy();
  });

  it("switches every tool of a choice off together, sorted, saves, and counts the choice once", async () => {
    const save = vi.fn(async () => undefined);
    render(<Harness deps={depsWith(save)} />);
    fireEvent.click(await screen.findByRole("switch", { name: "PowerPoint" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith(expect.anything(), {
      chatDisabledTools: ["edit_slides", "make_slides"],
      chatEnabledTools: []
    });
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "PowerPoint" }).getAttribute("aria-checked")).toBe(
        "false"
      )
    );
    expect(screen.getByLabelText("off").textContent).toBe("1");
    expect(screen.getByLabelText("changed").textContent).toBe("true");
  });

  it("starts a default-deferred choice off, pins it on, and leaves no entry when it goes back", async () => {
    const deferred: ActiveToolCatalogView = {
      groups: [],
      onboarding: [
        {
          id: "presentations",
          label: "PowerPoint",
          tools: [{ name: "make_slides", tokens: 1800, defaultDeferred: true, active: false }]
        }
      ]
    };
    let record: Record<string, unknown> = {};
    const save = vi.fn(async (next: Record<string, unknown>) => {
      record = next;
    });
    const deps = {
      loadToolCatalog: following(deferred, () => record),
      settings: { load: async () => record, save }
    } as unknown as OnboardingDeps;
    render(<Harness deps={deps} />);
    const toggle = await screen.findByRole("switch", { name: "PowerPoint" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByLabelText("off").textContent).toBe("1");
    fireEvent.click(toggle);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenLastCalledWith(expect.anything(), {
      chatDisabledTools: [],
      chatEnabledTools: ["make_slides"]
    });
    await waitFor(() => expect(screen.getByLabelText("off").textContent).toBe("0"));
    fireEvent.click(screen.getByRole("switch", { name: "PowerPoint" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save).toHaveBeenLastCalledWith(expect.anything(), { chatEnabledTools: [] });
  });

  it("puts the switch back and says why when the save fails", async () => {
    const save = vi.fn(async () => {
      throw new Error("disk full");
    });
    render(<Harness deps={depsWith(save)} />);
    fireEvent.click(await screen.findByRole("switch", { name: "PowerPoint" }));
    expect(await screen.findByText("disk full")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "PowerPoint" }).getAttribute("aria-checked")).toBe(
      "true"
    );
  });

  it("writes over the record as it is now, and offers no switch when it cannot be read", async () => {
    let stored: Record<string, unknown> = { themeId: "system" };
    const save = vi.fn(async () => undefined);
    const deps = {
      loadToolCatalog: async () => catalog,
      settings: { load: async () => stored, save }
    } as unknown as OnboardingDeps;
    render(<Harness deps={deps} />);
    const toggle = await screen.findByRole("switch", { name: "PowerPoint" });
    stored = { themeId: "system", defaultModel: "picked-meanwhile" };
    fireEvent.click(toggle);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ defaultModel: "picked-meanwhile" }),
      { chatDisabledTools: ["edit_slides", "make_slides"], chatEnabledTools: [] }
    );
    cleanup();

    const unread = {
      loadToolCatalog: async () => catalog,
      settings: { load: async () => null, save }
    } as unknown as OnboardingDeps;
    render(<Harness deps={unread} />);
    expect(await screen.findByText(uiText("settings.generic.noRecord"))).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "PowerPoint" })).toBeNull();
  });
});
