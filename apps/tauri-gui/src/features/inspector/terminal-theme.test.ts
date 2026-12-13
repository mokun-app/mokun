import { describe, expect, it } from "vitest";
import { paletteFor } from "../../ui/theme/tokens.js";
import { xtermTheme } from "./terminal-theme.js";

describe("xtermTheme", () => {
  it("paints the drawer's own surface and ink, per mode", () => {
    for (const mode of ["light", "dark"] as const) {
      const palette = paletteFor(mode);
      expect(xtermTheme(mode)).toMatchObject({
        background: palette.sidebarBackground,
        foreground: palette.ink,
        cursor: palette.accent
      });
    }
    expect(xtermTheme("light").black).not.toBe(xtermTheme("dark").black);
  });

  it("fills all sixteen ANSI slots from tokens", () => {
    const theme = xtermTheme("dark");
    const slots = [
      "black",
      "red",
      "green",
      "yellow",
      "blue",
      "magenta",
      "cyan",
      "white",
      "brightBlack",
      "brightRed",
      "brightGreen",
      "brightYellow",
      "brightBlue",
      "brightMagenta",
      "brightCyan",
      "brightWhite"
    ] as const;
    for (const slot of slots) expect(theme[slot], slot).toMatch(/^#[0-9a-f]{6}$/i);
  });
});
