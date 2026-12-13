// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readDesignPack } from "../../domain/design-catalog.js";
import { PARITY_DESIGN_PACK } from "../../test/fixtures/design.js";
import { defaultDesignSystemId, DefaultDesignSystemRow } from "./DefaultDesignSystemRow.js";
import { GenericSettingsSection } from "./GenericSettingsSection.js";
import { findSettingsSchema } from "./settings-schema.js";

const DESIGN_SYSTEMS = readDesignPack(PARITY_DESIGN_PACK).designSystems;
const chatsSchema = findSettingsSchema("chats");

function renderChats(stored: Record<string, unknown>) {
  if (!chatsSchema) throw new Error("settings schema missing");
  const save = vi.fn().mockResolvedValue(undefined);
  render(
    <GenericSettingsSection
      mode="light"
      category={chatsSchema}
      actions={{ load: vi.fn().mockResolvedValue(stored), save }}
      slots={{
        defaultDesignSystem: (context) => (
          <DefaultDesignSystemRow
            mode="light"
            onLoad={vi.fn().mockResolvedValue(DESIGN_SYSTEMS)}
            {...context}
          />
        )
      }}
    />
  );
  return save;
}

describe("DefaultDesignSystemRow", () => {
  it("reads an empty or missing value as no default", () => {
    expect(defaultDesignSystemId({})).toBeNull();
    expect(defaultDesignSystemId({ defaultDesignSystem: "  " })).toBeNull();
    expect(defaultDesignSystemId({ defaultDesignSystem: "minimal" })).toBe("minimal");
  });

  it("sits next to the design-quality switch and names the saved system", async () => {
    renderChats({ designEverywhere: true, defaultDesignSystem: "minimal" });
    expect(await screen.findByText("Default design system")).toBeDefined();
    expect(screen.getByRole("switch", { name: "Design quality in every chat" })).toBeDefined();
    const trigger = await screen.findByRole("button", { name: "Design system" });
    await waitFor(() => expect(trigger.textContent).toContain("Minimal"));
  });

  it("saves the pick and clears it, keeping every other stored key", async () => {
    const save = renderChats({ designEverywhere: true, browserDeveloperMode: true });
    const trigger = await screen.findByRole("button", { name: "Design system" });
    await waitFor(() => expect(trigger.textContent).toContain("None"));
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole("radio", { name: "Acme Brand" }));
    await waitFor(() =>
      expect(save).toHaveBeenLastCalledWith({
        designEverywhere: true,
        browserDeveloperMode: true,
        defaultDesignSystem: "acme-brand"
      })
    );

    fireEvent.click(screen.getByRole("button", { name: "Design system" }));
    fireEvent.click(await screen.findByRole("radio", { name: "None" }));
    await waitFor(() =>
      expect(save).toHaveBeenLastCalledWith({
        designEverywhere: true,
        browserDeveloperMode: true,
        defaultDesignSystem: ""
      })
    );
  });

  it("shows none for an id the catalog no longer lists", async () => {
    renderChats({ defaultDesignSystem: "removed-system" });
    const trigger = await screen.findByRole("button", { name: "Design system" });
    await waitFor(() => expect(trigger.textContent).toContain("None"));
  });
});
