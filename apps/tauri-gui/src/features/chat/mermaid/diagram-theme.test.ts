import { describe, expect, it } from "vitest";
import { blendOver, darkPalette, fontStacks, lightPalette } from "../../../ui/theme/tokens.js";
import { DIAGRAM_FONT_PX } from "./diagram-layout.js";
import { diagramTheme } from "./diagram-theme.js";

describe("diagramTheme", () => {
  it("fills the shared role mapping from the light palette", () => {
    const { theme, themeVariables: v } = diagramTheme("light");
    expect(theme).toBe("base");
    expect(v.fontFamily).toBe(fontStacks.chrome);
    expect(v.fontSize).toBe(`${DIAGRAM_FONT_PX}px`);
    expect(v.background).toBe(lightPalette.panelBackground);
    expect(v.primaryColor).toBe(lightPalette.panelMuted);
    expect(v.primaryBorderColor).toBe(lightPalette.border);
    expect(v.textColor).toBe(lightPalette.ink);
    expect(v.nodeTextColor).toBe(lightPalette.ink);
    expect(v.edgeLabelBackground).toBe(lightPalette.panelBackground);
    expect(v.actorBkg).toBe(v.primaryColor);
    expect(v.actorBorder).toBe(lightPalette.border);
    expect(v.clusterBorder).toBe(lightPalette.borderSoft);
  });

  it("draws edges in muted ink, not accent and not the faint border", () => {
    for (const palette of [lightPalette, darkPalette]) {
      const v = diagramTheme(palette === lightPalette ? "light" : "dark").themeVariables;
      expect(v.lineColor).toBe(palette.inkMuted);
      expect(v.signalColor).toBe(palette.inkMuted);
      expect(v.lineColor).not.toBe(palette.accent);
      expect(v.lineColor).not.toBe(palette.borderSoft);
    }
  });

  it("uses the accent only for notes, tinted at 12 percent over the block", () => {
    const v = diagramTheme("dark").themeVariables;
    expect(v.noteBkgColor).toBe(blendOver(darkPalette.accent, 0.12, darkPalette.panelBackground));
    expect(v.noteBorderColor).toBe(darkPalette.accent);
    const accentValues = Object.entries(v).filter(([, value]) => value === darkPalette.accent);
    expect(accentValues.map(([key]) => key)).toEqual(["noteBorderColor"]);
  });

  it("emits opaque hex only, in both modes", () => {
    for (const mode of ["light", "dark"] as const) {
      const colors = Object.entries(diagramTheme(mode).themeVariables).filter(
        ([key]) => key !== "fontFamily" && key !== "fontSize"
      );
      for (const [, value] of colors) expect(value).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("uses dark tokens in dark mode", () => {
    const v = diagramTheme("dark").themeVariables;
    expect(v.background).toBe(darkPalette.panelBackground);
    expect(v.textColor).toBe(darkPalette.ink);
  });
});
