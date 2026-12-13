import { describe, expect, it } from "vitest";

import { readSwiftModule } from "./swift-read.js";
import { createTokenIndex, type NativeToken } from "./tokens.js";

async function tokensOf(source: string): Promise<NativeToken[]> {
  const module = await readSwiftModule("Theme.swift", source);
  return createTokenIndex(
    (module?.statics ?? []).map((member) => ({ ...member, file: "Theme.swift" }))
  ).tokens;
}

const byName = (tokens: readonly NativeToken[]): Record<string, NativeToken> =>
  Object.fromEntries(tokens.map((token) => [`${token.owner}.${token.name}`, token]));

describe("native token reader", () => {
  it("reads colors from components, hex literals, white, light/dark pairs and opacity", async () => {
    const tokens = byName(
      await tokensOf(`
import SwiftUI
enum Palette {
    static let sky = Color(red: 0.2, green: 0.4, blue: 0.6)
    static let ns = NSColor(srgbRed: 1, green: 0, blue: 0, alpha: 1)
    static let hexed = Color(hex: 0x3E63DD)
    static let quoted = Color(hex: "#112233")
    static let gray = Color(white: 0.5)
    static let veil = Color.black.opacity(0.4)
    static let paper = dynamicColor(light: Color(white: 1), dark: Color(white: 0.1))
    static let tint = Palette.sky.opacity(0.5)
    static let alias = Palette.sky
}`)
    );
    expect(tokens["Palette.sky"]).toMatchObject({ kind: "color", value: "#336699" });
    expect(tokens["Palette.ns"]?.value).toBe("#ff0000");
    expect(tokens["Palette.hexed"]?.value).toBe("#3e63dd");
    expect(tokens["Palette.quoted"]?.value).toBe("#112233");
    expect(tokens["Palette.gray"]?.value).toBe("#808080");
    expect(tokens["Palette.veil"]?.value).toBe("rgba(0, 0, 0, 0.4)");
    expect(tokens["Palette.paper"]).toMatchObject({ value: "#ffffff", dark: "#1a1a1a" });
    expect(tokens["Palette.tint"]?.value).toBe("rgba(51, 102, 153, 0.5)");
    expect(tokens["Palette.alias"]).toMatchObject({ value: "#336699", alias: "Palette.sky" });
  });

  it("follows a private tuple of colors, whatever the function that wraps it is called", async () => {
    const tokens = byName(
      await tokensOf(`
enum Palette {
    private static let ink = (light: Color(white: 0), dark: Color(white: 1))
    static let text = anyName(light: ink.light, dark: ink.dark)
}`)
    );
    expect(tokens["Palette.text"]).toMatchObject({ value: "#000000", dark: "#ffffff" });
  });

  it("reads numbers: CGFloat is a length, a ratio and an Int are numbers; arithmetic and negatives evaluate", async () => {
    const tokens = byName(
      await tokensOf(`
enum Metrics {
    static let radius: CGFloat = 14
    static let gap = 8
    static let leading: CGFloat = 0.28
    static let double: CGFloat = radius * 2 + 1
    static let pull: CGFloat = -4
    static let broken = someFunction()
    static let words = "text"
}`)
    );
    expect(tokens["Metrics.radius"]).toMatchObject({ kind: "length", value: "14px" });
    expect(tokens["Metrics.gap"]).toMatchObject({ kind: "number", value: "8" });
    expect(tokens["Metrics.leading"]).toMatchObject({ kind: "number", value: "0.28" });
    expect(tokens["Metrics.double"]?.value).toBe("29px");
    expect(tokens["Metrics.pull"]?.value).toBe("-4px");
    expect(tokens["Metrics.broken"]).toBeUndefined();
    expect(tokens["Metrics.words"]).toBeUndefined();
  });

  it("reads tokens in nested types and in extensions, and resolves a reference by its type's last name", async () => {
    const tokens = byName(
      await tokensOf(`
enum Theme {
    enum Space { static let sm: CGFloat = 8 }
    static let pad: CGFloat = Space.sm * 2
}
extension Color {
    static let brand = Color(red: 1, green: 0, blue: 0)
}`)
    );
    expect(tokens["Theme.Space.sm"]?.value).toBe("8px");
    expect(tokens["Theme.pad"]?.value).toBe("16px");
    expect(tokens["Color.brand"]?.value).toBe("#ff0000");
  });

  it("does not guess: an unresolvable reference or a dynamic color is no token", async () => {
    const tokens = await tokensOf(`
enum Theme {
    static let loop = Theme.loop
    static let dynamic = Color(nsColor: NSColor(name: nil) { _ in .red })
}`);
    expect(tokens).toEqual([]);
  });
});
