// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { JSX, ReactNode } from "react";
import {
  SettingsPaneCard,
  SettingsPaneTitleContext,
  SettingsRow,
  settingsCardBlocks
} from "./SettingsPaneCard.js";

function Note({ children }: { children: ReactNode }): JSX.Element {
  return <span>{children}</span>;
}
Note.settingsRole = "note" as const;

describe("settingsCardBlocks", () => {
  it("joins a note to the row above and splits the card at a bare child", () => {
    expect(settingsCardBlocks(["row", "note", "row", "bare", "note", "row"])).toEqual([
      { kind: "card", cells: [[0, 1], [2]] },
      { kind: "bare", index: 3 },
      { kind: "card", cells: [[4], [5]] }
    ]);
    expect(settingsCardBlocks([])).toEqual([]);
  });
});

describe("SettingsPaneCard", () => {
  it("renders one row per child (fragments flattened), notes inside their row", () => {
    const { container } = render(
      <SettingsPaneCard mode="light" title="Section" subtitle="One line">
        <SettingsRow mode="light" title="First" detail="Detail" />
        <Note>First note</Note>
        <>
          <SettingsRow mode="light" title="Second" />
          {null}
          <SettingsRow mode="light" title="Third" />
        </>
      </SettingsPaneCard>
    );
    expect(screen.getByRole("heading", { name: "Section" })).toBeDefined();
    expect(screen.getByText("One line")).toBeDefined();
    const rows = container.querySelectorAll("[data-settings-row]");
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain("First note");
  });

  it("skips the header of the pane's lead section and keeps a nested section out of the card", () => {
    const { container } = render(
      <SettingsPaneTitleContext.Provider value="Lead">
        <SettingsPaneCard mode="light" title="Lead">
          <SettingsRow mode="light" title="Row" />
          <SettingsPaneCard mode="light" title="Nested">
            <SettingsRow mode="light" title="Inner" />
          </SettingsPaneCard>
        </SettingsPaneCard>
      </SettingsPaneTitleContext.Provider>
    );
    expect(screen.queryByRole("heading", { name: "Lead" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Nested" })).toBeDefined();
    const cards = container.querySelectorAll("[data-settings-card]");
    expect(cards).toHaveLength(2);
    expect(cards[0]?.textContent).not.toContain("Inner");
  });
});
