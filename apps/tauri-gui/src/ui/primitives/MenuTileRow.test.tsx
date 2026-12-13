// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { paletteFor, withAlpha } from "../theme/tokens.js";
import { MenuTileRow } from "./MenuTileRow.js";

/** jsdom normalizes colors; route the expectation through the same parser. */
function cssColor(value: string): string {
  const probe = document.createElement("span");
  probe.style.color = value;
  return probe.style.color;
}

function tileOf(name: string): HTMLElement {
  return screen.getByRole("menuitem", { name }).firstElementChild as HTMLElement;
}

describe("MenuTileRow", () => {
  const palette = paletteFor("light");

  it("paints uniform muted tiles and neutral count capsules for inactive rows", () => {
    render(
      <>
        <MenuTileRow mode="light" glyph="paperclip" title="Attach files" onSelect={() => {}} />
        <MenuTileRow mode="light" glyph="book" title="Skills" badge="3" onSelect={() => {}} />
      </>
    );
    for (const name of ["Attach files", "Skills"]) {
      const tile = tileOf(name);
      expect(tile.style.background).toBe(cssColor(palette.panelMuted));
      expect(tile.style.color).toBe(cssColor(palette.inkSecondary));
    }
    const badge = screen.getByText("3");
    expect(badge.style.background).toBe(cssColor(palette.panelMuted));
    expect(badge.style.color).toBe(cssColor(palette.inkSecondary));
  });

  it("gives only the active row the accent tile, capsule and checkmark", () => {
    render(
      <MenuTileRow
        mode="light"
        role="menuitemradio"
        glyph="globe"
        title="Providers"
        badge="2"
        active
        trailing="check"
        onSelect={() => {}}
      />
    );
    const row = screen.getByRole("menuitemradio", { name: "Providers" });
    const tile = row.firstElementChild as HTMLElement;
    expect(tile.style.background).toBe(cssColor(withAlpha(palette.accent, 0.12)));
    expect(tile.style.color).toBe(cssColor(palette.accent));
    expect(screen.getByText("2").style.color).toBe(cssColor(palette.accent));
    expect(row.getAttribute("aria-checked")).toBe("true");
  });
});
