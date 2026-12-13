// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState, type JSX } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActiveToolCatalogView } from "../../domain/active-tools.js";
import { uiText } from "../../i18n/ui-text.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import { ToolsStep } from "./ToolsStep.js";

afterEach(cleanup);

const catalog: ActiveToolCatalogView = {
  groups: [
    {
      id: "web",
      label: "Web",
      tools: [{ name: "web_search", tokens: 500 }]
    }
  ],
  onboarding: [
    {
      id: "presentations",
      label: "PowerPoint",
      tools: [
        { name: "make_slides", tokens: 1800 },
        { name: "edit_slides", tokens: 600 }
      ]
    }
  ]
};

function Harness({ deps }: { deps: OnboardingDeps }): JSX.Element {
  const [disabled, setDisabled] = useState<string[]>([]);
  return <ToolsStep mode="light" deps={deps} disabled={disabled} onDisabledChange={setDisabled} />;
}

function depsWith(save: (settings: Record<string, unknown>) => Promise<void>): OnboardingDeps {
  return {
    loadToolCatalog: async () => catalog,
    settings: { load: async () => ({ themeId: "system" }), save }
  } as unknown as OnboardingDeps;
}

describe("ToolsStep", () => {
  it("shows the runtime's onboarding choices, not the catalog groups", async () => {
    render(<Harness deps={depsWith(async () => undefined)} />);
    expect(await screen.findByRole("switch", { name: "PowerPoint" })).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "Web" })).toBeNull();
    expect(screen.getByText(uiText("onboarding.tools.title"))).toBeTruthy();
  });

  it("switches every tool of a choice off together, sorted, and saves", async () => {
    const save = vi.fn(async () => undefined);
    render(<Harness deps={depsWith(save)} />);
    fireEvent.click(await screen.findByRole("switch", { name: "PowerPoint" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith({
      themeId: "system",
      chatDisabledTools: ["edit_slides", "make_slides"]
    });
    expect(screen.getByRole("switch", { name: "PowerPoint" }).getAttribute("aria-checked")).toBe(
      "false"
    );
  });
});
