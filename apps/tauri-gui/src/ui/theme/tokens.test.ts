import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { SHELL_MODAL_METRICS } from "../../application/derived/shell-modal-metrics.js";
import { DARK_INTERACTION, LIGHT_INTERACTION } from "./palette.generated.js";
import { syntaxColors } from "../../features/editor/editor-theme.js";
import { gitBadge } from "../../features/inspector/explorer-model.js";
import { badgeHex } from "../../features/inspector/ExplorerRows.js";
import { fileKindTint } from "../../domain/artifact-kind.js";
import {
  buttonStateOpacity,
  chatSize,
  clampTypeSize,
  chipSpec,
  controlSizes,
  darkPalette,
  focusRing,
  headerMetrics,
  hierarchyTiers,
  dividerAlpha,
  elevation,
  fontStacks,
  iconSizes,
  labelSpec,
  layers,
  lineHeights,
  lightPalette,
  motion,
  noticeMetrics,
  motionCycle,
  motionDuration,
  paletteFor,
  selectedRowCardStyle,
  sidebarDerivedColors,
  proseMatchedSize,
  radii,
  sidebarMetrics,
  statusColors,
  darkTints,
  lightTints,
  tintColor,
  controlHeightScale,
  opacity,
  setIncreasedContrast,
  spaceScale,
  sfLineHeight,
  textRoles,
  textSizeScale,
  tileSizes,
  transientMs,
  typeScale,
  weights
} from "./tokens.js";

// Colors are generated from contracts/palette.json (freshness: scripts/palette-generate.test.mjs);
// the metrics below stay pinned to the Swift sources.
describe("Swift parity", () => {
  // The Mac editor surface twins (`dynamicNSColor` in MokunTheme.swift) alias palette roles; the
  // syntax hues and tints are generated colorsets and need no pin (scripts/palette-generate.test.mjs).
  it("pins the eyebrow, section title and chip specs to the Swift owners", () => {
    // Mac: `mokunSectionLabel()` / `mokunSectionTitle()` (MokunControls.swift), `MokunChip`
    // (MokunChip.swift); values in MokunFonts.swift. Tauri: `Eyebrow` / `SectionTitle` / `Chip`.
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
    const fonts = readFileSync(
      path.join(repo, "packages/swift-gui/Mokun/App/MokunFonts.swift"),
      "utf8"
    );
    const controls = readFileSync(
      path.join(repo, "packages/swift-gui/Mokun/App/MokunControls.swift"),
      "utf8"
    );
    const swiftEnum = (name: string): Record<string, number> => {
      const body = new RegExp(`enum ${name} \\{([\\s\\S]*?)\\n\\}`).exec(fonts)?.[1] ?? "";
      return Object.fromEntries(
        [...body.matchAll(/static let (\w+): CGFloat = ([\d.]+)/g)].map((m) => [m[1], Number(m[2])])
      );
    };
    expect(swiftEnum("MokunLabelSpec")).toEqual({ eyebrowKerning: labelSpec.eyebrowLetterSpacing });
    expect(swiftEnum("MokunChipSpec")).toEqual({ ...chipSpec });
    // The eyebrow is the sectionLabel step, semibold, uppercase, muted ink; the title the
    // sectionTitle step, semibold, ink — in the one modifier each.
    expect(typeScale.sectionLabel).toBe(11);
    expect(typeScale.sectionTitle).toBe(15);
    expect(controls).toMatch(
      /func mokunSectionLabel\(\)[\s\S]*?MokunType\.sectionLabel, weight: \.semibold[\s\S]*?inkMuted[\s\S]*?\.textCase\(\.uppercase\)[\s\S]*?\.kerning\(MokunLabelSpec\.eyebrowKerning\)/
    );
    expect(controls).toMatch(
      /func mokunSectionTitle\(\)[\s\S]*?MokunType\.sectionTitle, weight: \.semibold[\s\S]*?MokunTheme\.ink\)/
    );
    // Chip heights are the 24 / 28 control steps on both clients.
    const chip = readFileSync(
      path.join(repo, "packages/swift-gui/Mokun/App/MokunChip.swift"),
      "utf8"
    );
    expect(chip).toContain(`MokunControlSize.compactIcon`);
    expect(chip).toContain(`MokunControlSize.miniIcon`);
    expect([controlSizes.compactIcon, controlSizes.miniIcon]).toEqual([28, 24]);
  });

  it("pins the panel text ladder to its contract and the Swift tiers, and keeps it monotonic", () => {
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
    const contract = JSON.parse(
      readFileSync(path.join(repo, "contracts/text-hierarchy.json"), "utf8")
    ) as {
      inkOrder: string[];
      tiers: { tier: string; role: string; weight: string; ink: string }[];
    };
    const ladder = Object.entries(hierarchyTiers);
    expect(ladder.map(([tier, spec]) => ({ tier, ...spec }))).toEqual(contract.tiers);

    const swift = readFileSync(
      path.join(repo, "packages/swift-gui/Mokun/App/MokunPanelList.swift"),
      "utf8"
    );
    const swiftTiers = [
      ...swift.matchAll(/case \.(\w+): \(\.(\w+), \.(\w+), MokunTheme\.(\w+)\)/g)
    ].map((m) => ({ tier: m[1], role: m[2], weight: m[3], ink: m[4] }));
    expect(swiftTiers).toEqual(contract.tiers);

    // No tier is larger, heavier or darker than the one above it, and each differs from it in one of the three.
    const rank = (ink: string): number => contract.inkOrder.indexOf(ink);
    for (let i = 1; i < ladder.length; i += 1) {
      const [upperName, upper] = ladder[i - 1] ?? [];
      const [lowerName, lower] = ladder[i] ?? [];
      if (!upper || !lower) throw new Error("ladder has a gap");
      const label = `${lowerName} under ${upperName}`;
      expect(textRoles[lower.role].size, label).toBeLessThanOrEqual(textRoles[upper.role].size);
      expect(weights[lower.weight], label).toBeLessThanOrEqual(weights[upper.weight]);
      expect(rank(lower.ink), label).toBeGreaterThanOrEqual(rank(upper.ink));
      expect(
        textRoles[lower.role].size < textRoles[upper.role].size ||
          weights[lower.weight] < weights[upper.weight] ||
          rank(lower.ink) > rank(upper.ink),
        label
      ).toBe(true);
    }
  });

  it("pins the Mac editor surface twins to the palette", () => {
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
    const source = readFileSync(
      path.join(repo, "packages/swift-gui/Mokun/App/MokunTheme.swift"),
      "utf8"
    );
    const num = "([\\d.]+)";
    const pattern = new RegExp(
      `static let (\\w+) = dynamicNSColor\\(\\s*light: NSColor\\(srgbRed: ${num}, green: ${num}, blue: ${num}, alpha: 1\\),\\s*dark: NSColor\\(srgbRed: ${num}, green: ${num}, blue: ${num}, alpha: 1\\)`,
      "g"
    );
    const hex = (triple: string[]): string =>
      `#${triple
        .map((c) =>
          Math.round(Number(c) * 255)
            .toString(16)
            .padStart(2, "0")
        )
        .join("")
        .toUpperCase()}`;
    const surfaces = {
      windowChromeBackground: "sidebarBackground",
      sidebarChromeBackground: "sidebarBackground",
      editorText: "ink"
    } as const;
    const seen = new Set<string>();
    for (const match of source.matchAll(pattern)) {
      const [, name, ...values] = match as unknown as [string, string, ...string[]];
      if (!(name in surfaces)) continue;
      const key = surfaces[name as keyof typeof surfaces];
      expect(hex(values.slice(0, 3)), `${name} light`).toBe(lightPalette[key]);
      expect(hex(values.slice(3, 6)), `${name} dark`).toBe(darkPalette[key]);
      seen.add(name);
    }
    expect([...seen].sort()).toEqual(Object.keys(surfaces).sort());
    expect(syntaxColors("light").keyword).toBe(lightPalette.accent);
    expect(syntaxColors("dark").string).toBe(darkPalette.success);
  });

  it("pins the toast, copied-flash and notice-card spec to the Mac MokunMotion / MokunNoticeMetrics", () => {
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
    const mac = ["MokunFonts.swift", "MokunControls.swift", "MokunNoticeCard.swift"]
      .map((file) => readFileSync(path.join(repo, "packages/swift-gui/Mokun/App", file), "utf8"))
      .join("\n");
    const swift = (name: string, scope = mac): number =>
      Number(
        new RegExp(`static let ${name}: (?:CGFloat|Double|TimeInterval) = ([\\d.]+)`).exec(
          scope
        )?.[1]
      );
    const noticeBlock = /enum MokunNoticeMetrics \{([\s\S]*?)\n\}/.exec(mac)?.[1] ?? "";
    expect(swift("toastSeconds") * 1000).toBe(transientMs.toast);
    expect(swift("toastActionSeconds") * 1000).toBe(transientMs.toastWithAction);
    expect(swift("copiedSeconds") * 1000).toBe(transientMs.copied);
    for (const key of [
      "fillAlpha",
      "strokeAlpha",
      "glyph",
      "gap",
      "paddingH",
      "paddingV"
    ] as const) {
      expect(swift(key, noticeBlock), key).toBe(noticeMetrics[key]);
    }
  });

  it("matches the Mac MokunTheme reading metrics", () => {
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
    // Reading metrics live on the Mac side in MokunTheme / MokunType / ChatTextSize.
    const mac = [
      "packages/swift-gui/Mokun/App/MokunFonts.swift",
      "packages/swift-gui/Mokun/App/MokunTheme.swift",
      "packages/swift-gui/Mokun/App/ChatTextSize.swift"
    ]
      .map((file) => readFileSync(path.join(repo, file), "utf8"))
      .join("\n");
    const swiftNumber = (name: string): number =>
      Number(new RegExp(`static let ${name}: (?:CGFloat|Double) = ([\\d.]+)`).exec(mac)?.[1]);
    expect(swiftNumber("contentColumnWidth")).toBe(typeScale.contentColumnWidth);
    expect(swiftNumber("answerLineSpacing")).toBe(typeScale.answerLineSpacing);
    expect(swiftNumber("secondaryLineSpacing")).toBe(typeScale.secondaryLineSpacing);
    expect(swiftNumber("defaultPoints")).toBe(typeScale.chatBase);
    // Chrome type ramp and control heights (MokunType / MokunControlSize).
    const block = (name: string): Record<string, number> =>
      Object.fromEntries(
        [
          ...(new RegExp(`enum ${name} \\{([\\s\\S]*?)\\n\\}`).exec(mac)?.[1] ?? "").matchAll(
            /static let (\w+): CGFloat = (\d+(?:\.\d+)?)$/gm
          )
        ].map((m) => [m[1], Number(m[2])])
      );
    const type = block("MokunType");
    for (const key of [
      "body",
      "bodySmall",
      "label",
      "sectionTitle",
      "caption",
      "sectionLabel",
      "badge",
      "monoCaption",
      "micro",
      "heading",
      "panelTitle",
      "headline",
      "modalTitle",
      "pageTitle",
      "displayTitle"
    ] as const)
      expect(type[key], `MokunType.${key}`).toBe(typeScale[key]);
    expect(block("MokunIconSize")).toEqual({ ...iconSizes });
    expect(block("MokunTileSize")).toEqual({ ...tileSizes });
    // Text roles: `MokunTextRole` (MokunFonts.swift) lists the same roles with the
    // same size, weight, face and tracking as `textRoles`.
    const swiftWeight: Record<string, number> = {
      regular: weights.regular,
      medium: weights.medium,
      semibold: weights.semibold,
      bold: weights.bold
    };
    const swiftRoles = Object.fromEntries(
      [
        ...mac.matchAll(
          /static let (\w+) = MokunTextRole\(\s*size: MokunType\.(\w+), weight: \.(\w+)(?:, face: \.(\w+))?(?:, tracking: ([\w.]+))?\)/g
        )
      ].map((m) => [
        m[1],
        {
          size: type[m[2] ?? ""],
          weight: swiftWeight[m[3] ?? ""],
          face: m[4] ?? "chrome",
          lineSpacing: 0,
          tracking:
            m[5] === "MokunLabelSpec.eyebrowKerning"
              ? labelSpec.eyebrowLetterSpacing
              : Number(m[5] ?? 0)
        }
      ])
    );
    expect(swiftRoles).toEqual(JSON.parse(JSON.stringify(textRoles)));
    // The line height of a role is the SF line box plus its leading.
    for (const [name, role] of Object.entries(textRoles))
      expect(lineHeights[name as keyof typeof lineHeights], name).toBe(
        `${sfLineHeight(role.size) + role.lineSpacing}px`
      );
    const control = block("MokunControlSize");
    for (const key of [
      "miniIcon",
      "compactIcon",
      "regularIcon",
      "toolbarIcon",
      "compactPill",
      "fontStepper",
      "row",
      "menuRow",
      "segment",
      "treeRow",
      "toolbarButton"
    ] as const)
      expect(control[key], `MokunControlSize.${key}`).toBe(controlSizes[key]);
    expect(control.primaryButton).toBe(controlSizes.primaryButtonMinHeight);
    expect(control.secondaryButton).toBe(controlSizes.secondaryButtonHeight);
    expect(control.textField).toBe(controlSizes.textFieldHeight);
    // Named alpha scale (MokunOpacity): every Swift step, same name and value.
    const swiftOpacity = Object.fromEntries(
      [
        ...readFileSync(
          path.join(repo, "packages/swift-gui/Mokun/App/MokunOpacity.swift"),
          "utf8"
        ).matchAll(/static let (\w+): Double = ([\d.]+)/g)
      ].map((m) => [m[1], Number(m[2])])
    );
    expect(Object.keys(swiftOpacity).length).toBeGreaterThan(7);
    expect({ ...opacity }).toEqual(swiftOpacity);
  });

  it("pins the header metrics and divider strengths to MokunHeaders.swift", () => {
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
    const source = readFileSync(
      path.join(repo, "packages/swift-gui/Mokun/App/MokunHeaders.swift"),
      "utf8"
    );
    const swift = Object.fromEntries(
      [...source.matchAll(/static let (\w+): CGFloat = ([\d.]+)/g)].map((m) => [m[1], Number(m[2])])
    );
    expect({ ...headerMetrics }).toEqual(swift);
    // One 32 pt inset: the shell dialog's content column and the page headers share it.
    const modal = readFileSync(
      path.join(repo, "packages/swift-gui/Mokun/Views/ShellModal.swift"),
      "utf8"
    );
    expect(modal).toContain("contentInset: CGFloat = MokunHeaderMetrics.pageInset");
    expect(SHELL_MODAL_METRICS.contentInset).toBe(headerMetrics.pageInset);
    expect(headerMetrics.paneHeight).toBe(controlSizes.row);
    const strengths = Object.fromEntries(
      [...source.matchAll(/case \.(\w+): return MokunOpacity\.(\w+)/g)].map((m) => [
        m[1],
        opacity[m[2] as keyof typeof opacity]
      ])
    );
    expect({ ...dividerAlpha }).toEqual(strengths);
  });

  it("moves ink and lines one step stronger under Increase Contrast", () => {
    setIncreasedContrast(true);
    try {
      for (const mode of ["light", "dark"] as const) {
        const base = mode === "dark" ? darkPalette : lightPalette;
        const strong = paletteFor(mode);
        expect(strong.inkSecondary).toBe(base.ink);
        expect(strong.inkMuted).toBe(base.inkSecondary);
        expect(strong.railInk).toBe(base.inkMuted);
        expect(strong.borderSoft).toBe(base.border);
        expect(strong.border).toBe(base.inkMuted);
        expect(strong.accent).toBe(base.accent);
      }
    } finally {
      setIncreasedContrast(false);
    }
    expect(paletteFor("light")).toBe(lightPalette);
  });

  it("resolves palettes by mode", () => {
    expect(paletteFor("light")).toBe(lightPalette);
    expect(paletteFor("dark")).toBe(darkPalette);
  });
});

describe("type helpers", () => {
  it("mirrors MokunType.clamped/chatSize/proseMatchedSize", () => {
    expect(clampTypeSize(9, 10, 13)).toBe(10);
    expect(clampTypeSize(15, 10, 13)).toBe(13);
    expect(chatSize(14, -2, 11, 13)).toBe(12);
    // Base 14 clamps into [caption 11, body 13] — same as Swift chatChrome.
    expect(chatSize(14, 0, 11, 13)).toBe(13);
    expect(proseMatchedSize(19)).toBe(17);
    expect(proseMatchedSize(11)).toBe(11);
    expect(proseMatchedSize(9)).toBe(11);
  });

  it("pins the bundled SF-style and Palatino-compatible faces", () => {
    expect(fontStacks.chrome.indexOf('"Geist Sans"')).toBe(0);
    expect(fontStacks.prose.indexOf('"Mokun Prose"')).toBe(0);
  });

  it("pins the type scale, icon, control, radius, and sidebar metrics", () => {
    expect(typeScale).toMatchObject({
      body: 14,
      bodySmall: 13,
      label: 13,
      caption: 12,
      sectionLabel: 11,
      badge: 11,
      panelTitle: 20,
      chatBase: 19,
      proseBlockGapEm: 0.75,
      listItemGapEm: 0.3,
      contentColumnWidth: 880,
      answerLineSpacing: 0.28,
      secondaryLineSpacing: 0.25
    });
    expect(iconSizes).toMatchObject({
      statusDot: 6,
      chevron: 10,
      inline: 13,
      toolbar: 16,
      hero: 26
    });
    expect(controlSizes).toMatchObject({
      miniIcon: 24,
      compactIcon: 28,
      regularIcon: 32,
      toolbarIcon: 36,
      toolbarButton: 32
    });
    expect(radii).toMatchObject({ row: 8, control: 10, emptyCard: 18 });
    expect(sidebarMetrics).toMatchObject({ rowHeight: 36, projectHeight: 52 });
    // Layout numbers live only in SHELL_METRICS (contracts/shell-layout.json).
    expect(Object.keys(sidebarMetrics)).not.toContain("width");
    expect(Object.keys(sidebarMetrics)).not.toContain("titlebarHeight");
  });

  it("keeps status and focus references on palette keys", () => {
    for (const key of Object.values(statusColors)) {
      expect(lightPalette[key]).toMatch(/^#[0-9A-F]{6}$/);
    }
    expect(lightPalette[focusRing.colorKey]).toMatch(/^#[0-9A-F]{6}$/);
    expect(motion.none).toBe("0ms");
  });
});

/** `--mokun-*` declarations of one theme stylesheet, keyed without prefix. */
describe("document shell", () => {
  const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    ""
  );
  const declarationsOf = (selector: string): string[] =>
    [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => (m[1] as string).split(",").some((s) => s.trim() === selector))
      .map((m) => m[2] as string);

  it("never scrolls or bounces the document, and leaves wheel chaining inside panes alone", () => {
    const root = declarationsOf("html").concat(declarationsOf("body")).join(";");
    expect(root).toMatch(/overflow:\s*hidden/);
    expect(root).toMatch(/overscroll-behavior:\s*none/);
    expect(declarationsOf("*").join(";")).not.toMatch(/overscroll-behavior/);
  });
});

describe("interaction states", () => {
  it("pins the Swift button-style opacities (MokunControls.swift)", () => {
    expect(buttonStateOpacity).toEqual({
      primary: { fill: 1, disabled: 0.4, labelDisabled: 0.75, shadow: 0.12, shadowPressed: 0.05 },
      secondary: { fill: 0.9, pressed: 0.55, stroke: 0.9, disabled: 0.55 },
      icon: { disabled: 0.4, fill: 0.58, pressed: 0.9, stroke: 0.62, strokePressed: 0.88 },
      dangerIcon: { label: 0.75, labelPressed: 0.9, fill: 0.2, pressed: 0.55, stroke: 0.2 }
    });
  });

  it("keeps selected text readable: ink on the selection tint is >= 4.5:1", () => {
    const luminance = (rgb: number[]): number => {
      const [r, g, b] = rgb.map((c) => {
        const v = c / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      }) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const hex = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    for (const mode of ["light", "dark"] as const) {
      const palette = mode === "dark" ? darkPalette : lightPalette;
      const match = /rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/.exec(
        (mode === "dark" ? DARK_INTERACTION : LIGHT_INTERACTION).selection
      );
      const [r, g, b, a] = (match?.slice(1) ?? []).map(Number) as [number, number, number, number];
      const under = hex(palette.panelBackground);
      const tint = [r, g, b].map((c, i) => c * a + (under[i] as number) * (1 - a));
      const [hi, lo] = [luminance(hex(palette.ink)), luminance(tint)].sort((x, y) => y - x) as [
        number,
        number
      ];
      expect((hi + 0.05) / (lo + 0.05), mode).toBeGreaterThanOrEqual(4.5);
    }
  });

  // WCAG AA for body text. Every ink and status token reaches 4.5:1 on every
  // surface it is drawn on; the label token reaches it on the accent fill.
  // The accent is the brand orange (product decision 2026-10-09): it marks
  // lines, glyphs and bold emphasis, so it is held to the 3:1 non-text floor
  // on the reading surfaces (the darker sidebar is a deliberate exception).
  // A failure means a color was lightened (or a surface darkened) below its
  // floor — re-derive it by lightness, keeping the hue.
  it("keeps every text token >= 4.5:1 on every surface, both modes", () => {
    const luminance = (h: string): number => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const v = parseInt(h.slice(i, i + 2), 16) / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      }) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: string, b: string): number => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
      return (hi + 0.05) / (lo + 0.05);
    };
    const textTokens = ["ink", "inkSecondary", "inkMuted", "success", "warning", "danger"] as const;
    const surfaces = [
      "windowBackground",
      "panelBackground",
      "panelMuted",
      "chromeRaised",
      "sidebarBackground"
    ] as const;
    for (const mode of ["light", "dark"] as const) {
      const palette = paletteFor(mode);
      for (const text of textTokens) {
        for (const surface of surfaces) {
          expect(
            ratio(palette[text], palette[surface]),
            `${mode} ${text} on ${surface}`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
      for (const surface of ["windowBackground", "panelBackground", "panelMuted"] as const) {
        expect(
          ratio(palette.accent, palette[surface]),
          `${mode} accent on ${surface}`
        ).toBeGreaterThanOrEqual(3);
      }
      expect(
        ratio(palette.onAccent, palette.accentFill),
        `${mode} onAccent`
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  // The rail ink is deliberately quieter than the AA text tokens: tool rails,
  // thinking and step details are chrome beside the answer, held to the 3.5:1
  // floor instead of 4.5:1. Under Increase Contrast it falls back to inkMuted.
  it("keeps railInk >= 3.5:1 on every surface and quieter than inkMuted, both modes", () => {
    const luminance = (h: string): number => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const v = parseInt(h.slice(i, i + 2), 16) / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      }) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: string, b: string): number => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
      return (hi + 0.05) / (lo + 0.05);
    };
    const surfaces = [
      "windowBackground",
      "panelBackground",
      "panelMuted",
      "chromeRaised",
      "sidebarBackground"
    ] as const;
    for (const mode of ["light", "dark"] as const) {
      const palette = paletteFor(mode);
      for (const surface of surfaces) {
        expect(
          ratio(palette.railInk, palette[surface]),
          `${mode} railInk on ${surface}`
        ).toBeGreaterThanOrEqual(3.5);
        expect(
          ratio(palette.railInk, palette[surface]),
          `${mode} railInk vs inkMuted on ${surface}`
        ).toBeLessThan(ratio(palette.inkMuted, palette[surface]));
      }
    }
  });
});

describe("categorical tints", () => {
  // `contracts/categorical-tints.json`: Swift `CategoricalTintsTests` asserts the same roles.
  it("resolves git status and file kinds to the shared roles", () => {
    const contract = JSON.parse(
      readFileSync(
        new URL("../../../../../contracts/categorical-tints.json", import.meta.url),
        "utf8"
      )
    ) as {
      gitStatus: Record<string, string>;
      fileKinds: { default: string; byExtension: Record<string, string> };
    };
    const role = (mode: "light" | "dark", name: string): string => {
      const palette = paletteFor(mode);
      const roles: Record<string, string> = {
        accent: palette.accent,
        success: palette.success,
        danger: palette.danger,
        warning: palette.warning,
        muted: palette.inkMuted,
        purple: tintColor(mode, "purple")
      };
      return roles[name] ?? "unknown role";
    };
    for (const mode of ["light", "dark"] as const) {
      for (const [code, name] of Object.entries(contract.gitStatus)) {
        expect(badgeHex(gitBadge(code).tone, mode), `git ${code} ${mode}`).toBe(role(mode, name));
      }
      for (const [ext, name] of Object.entries(contract.fileKinds.byExtension)) {
        expect(fileKindTint(`a.${ext}`), `file ${ext}`).toBe(name);
      }
      expect(fileKindTint("a.txt")).toBe(contract.fileKinds.default);
    }
  });

  it("defines every tint for both modes and resolves the accent from the palette", () => {
    expect(Object.keys(darkTints).sort()).toEqual(Object.keys(lightTints).sort());
    for (const value of [...Object.values(lightTints), ...Object.values(darkTints)]) {
      expect(value).toMatch(/^#[0-9A-F]{6}$/);
    }
    expect(tintColor("light", "accent")).toBe(lightPalette.accent);
    expect(tintColor("dark", "accent")).toBe(darkPalette.accent);
    expect(tintColor("dark", "teal")).toBe(darkTints.teal);
  });
});

/**
 * Design-token ratchet: feature, app and primitive chrome (TS, TSX and CSS)
 * take colors from the palette (`paletteFor`, `tintColor`, `projectColorHex`,
 * `shadowInk`, `scrim`), and controls from the shared primitives. White (text
 * on accent, page backgrounds) is the only literal; `rgb()` / `rgba()` /
 * `hsl()` literals and hex colors are caught everywhere except the token files
 * (`tokens.ts`, `light.css`, `dark.css`) and the art files below, which draw
 * with their own fixed colors.
 */
describe("design-token hygiene", () => {
  const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const ART_FILES = new Set([
    "features/chat/CompanionPet.tsx", // illustrated desk pet
    "features/shell/WindowControls.tsx", // OS traffic-light buttons
    "features/editor/editor-theme.ts", // syntax-highlight palette
    "features/mcp/McpBrandIcon.tsx", // third-party brand marks
    "features/chat/companion-pet.css", // illustrated desk pet
    "features/talk/talk-being.css", // the talk-mode being: an apricot orb with its own fixed gradient
    "features/settings/companion-pairing-views.tsx" // QR code quiet zone
  ]);
  const TOKEN_FILES = new Set([
    "ui/theme/tokens.ts",
    "ui/theme/button-spec.ts",
    "ui/theme/light.css",
    "ui/theme/dark.css",
    "ui/theme/palette.generated.ts",
    "ui/theme/palette-light.generated.css",
    "ui/theme/palette-dark.generated.css"
  ]);
  const QUOTED_HEX = /["'`]#([0-9a-f]{3,8})["'`]/gi;
  const CSS_HEX = /#([0-9a-f]{3,8})\b/gi;
  const FUNCTIONAL = /\b(?:rgba?|hsla?)\(\s*[\d.]/gi;
  const WHITE = new Set(["fff", "ffffff"]);

  function sources(dir: string, ext = /\.(ts|tsx)$/, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const abs = path.join(dir, name);
      if (statSync(abs).isDirectory()) sources(abs, ext, out);
      else if (ext.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(abs);
    }
    return out;
  }

  const files = ["features", "app"].flatMap((root) => sources(path.join(SRC, root)));
  const colorFiles = ["features", "app", "ui"].flatMap((root) =>
    sources(path.join(SRC, root), /\.(ts|tsx|css)$/)
  );

  it("keeps hard-coded colors out of feature and primitive chrome", () => {
    const hits: string[] = [];
    for (const abs of colorFiles) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (ART_FILES.has(rel) || TOKEN_FILES.has(rel)) continue;
      const text = readFileSync(abs, "utf8");
      const hex = rel.endsWith(".css") ? CSS_HEX : QUOTED_HEX;
      for (const match of text.matchAll(hex)) {
        if (!WHITE.has((match[1] ?? "").toLowerCase())) hits.push(`${rel}: ${match[0]}`);
      }
      for (const match of text.matchAll(FUNCTIONAL)) hits.push(`${rel}: ${match[0]}`);
    }
    expect(hits).toEqual([]);
  });

  it("draws failures through NoticeCard / InlineError, not a hand-rolled role=alert element", () => {
    // `InlineError` (ui/primitives) is the one inline danger line and `NoticeCard` (features/interactions)
    // the one banner; both own `role="alert"`. These files still lay out an alert beside their own
    // controls (dismiss, reload, retry) or as a bespoke card and move onto the cards file by file; the
    // baseline only shrinks.
    const BASELINE: Record<string, number> = {
      "features/agents/AgentPermissionSections.tsx": 1,
      "features/agents/agent-form.tsx": 1,
      "features/browser/BrowserCookieImportDialog.tsx": 1,
      "features/chat/Attachments.tsx": 1,
      "features/chat/CanvasActionButtons.tsx": 1,
      "features/chat/ComposerDockNotices.tsx": 1,
      "features/chat/ComposerQueueList.tsx": 1,
      "features/chat/EmailDraftCard.tsx": 1,
      "features/chat/FollowUpChips.tsx": 1,
      "features/chat/InlineWidget.tsx": 1,
      "features/chat/OpenInDesignPanel.tsx": 1,
      "features/chat/PlanApprovalCard.tsx": 1,
      "features/design/DesignCommentsPanel.tsx": 1,
      "features/design/DesignComposerCard.tsx": 1,
      "features/design/DesignHandOffDialog.tsx": 1,
      "features/design/DesignHandoffPicker.tsx": 1,
      "features/design/DesignPreviewBar.tsx": 1,
      "features/design/DesignPreviewPane.tsx": 1,
      "features/design/DesignVersionsPanel.tsx": 1,
      "features/docsync/DocSyncView.tsx": 1,
      "features/inspector/ExplorerInlineInput.tsx": 1,
      "features/library/LibraryPage.tsx": 1,
      "features/onboarding/AppsSection.tsx": 1,
      "features/projects/NewProjectDialog.tsx": 1,
      "features/welcome/WelcomeView.tsx": 1
    };
    const ELEMENT_ALERT = /<[a-z][a-z0-9]*\b[^<>]*?\brole="alert"/g;
    const found: Record<string, number> = {};
    for (const abs of files) {
      if (!abs.endsWith(".tsx")) continue;
      const count = [...readFileSync(abs, "utf8").matchAll(ELEMENT_ALERT)].length;
      if (count > 0) found[path.relative(SRC, abs).split(path.sep).join("/")] = count;
    }
    expect(found).toEqual(BASELINE);
  });

  it("draws the shared primitives' drop shadows from the elevation levels", () => {
    // A control's hairline shadow (blur < 6px) stays inline; a surface that floats takes a level.
    const drop = /\bpx\s+(\d+(?:\.\d+)?)px\s+\$\{withAlpha\(palette\.shadowInk/g;
    const hits: string[] = [];
    for (const abs of sources(path.join(SRC, "ui/primitives"))) {
      const text = readFileSync(abs, "utf8");
      for (const match of text.matchAll(drop)) {
        if (Number(match[1]) >= 6) hits.push(`${path.relative(SRC, abs)}: ${match[0]}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("dims and blurs every dialog backdrop through the one primitive", () => {
    // `MODAL_BACKDROP` (Dialog.tsx) is the only place that names the scrim or the backdrop blur;
    // Menu.tsx's own blur is the popup card's material, not a backdrop. The Mac twin lives in
    // swift-client-boundary.inventory.test.ts.
    const OWNER = "ui/primitives/Dialog.tsx";
    const MATERIAL = new Set(["ui/primitives/Menu.tsx"]);
    const hits: string[] = [];
    const overlays: string[] = [];
    for (const abs of colorFiles) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (TOKEN_FILES.has(rel)) continue;
      const text = readFileSync(abs, "utf8");
      if (rel !== OWNER && /--mokun-scrim|--mokun-backdrop-blur|palette\.scrim/.test(text)) {
        hits.push(`${rel}: scrim`);
      }
      if (rel !== OWNER && !MATERIAL.has(rel) && /backdrop-?filter/i.test(text)) {
        hits.push(`${rel}: blur`);
      }
      if (/position: "fixed",\s*inset: 0/.test(text) && !text.includes("MODAL_BACKDROP")) {
        overlays.push(rel);
      }
    }
    expect(hits).toEqual([]);
    // A full-window overlay without the backdrop must be a ModalSurface child or non-visual.
    expect(overlays.filter((rel) => rel !== OWNER)).toEqual([]);
  });

  it("stacks every layer through the layers table", () => {
    // Numeric `zIndex` / `z-index` live only in tokens.ts; globals.css mirrors the table as vars.
    const hits: string[] = [];
    for (const abs of colorFiles) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (TOKEN_FILES.has(rel)) continue;
      const text = readFileSync(abs, "utf8");
      for (const match of text.matchAll(/\bz-?[iI]ndex(?:=\{|:\s*|\s*=\s*)\s*-?\d+/g)) {
        hits.push(`${rel}: ${match[0]}`);
      }
    }
    expect(hits).toEqual([]);
    const css = readFileSync(path.join(SRC, "ui/theme/globals.css"), "utf8");
    for (const [name, value] of Object.entries(layers)) {
      expect(css).toContain(`--mokun-z-${name}: ${value};`);
    }
    const order = Object.values(layers);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(new Set(order).size).toBe(order.length);
  });

  it("leaves focus rings to the global :focus-visible rule", () => {
    // Fields, tabindex -1 containers and `data-focus-own` controls are quieted in globals.css;
    // an inline `outline: none` elsewhere hides the keyboard ring. CodeMirror styles its own.
    const OWN = new Set(["features/editor/editor-theme.ts"]);
    const hits: string[] = [];
    for (const abs of colorFiles) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (OWN.has(rel) || !/\.(ts|tsx)$/.test(rel)) continue;
      if (/outline:\s*["']none["']/.test(readFileSync(abs, "utf8"))) hits.push(rel);
    }
    expect(hits).toEqual([]);
    const css = readFileSync(path.join(SRC, "ui/theme/globals.css"), "utf8");
    expect(css).not.toMatch(/outline:\s*\d+px solid var\(--mokun-accent\)/);
  });

  it("gives controls the arrow cursor and keeps the hand for links", () => {
    const LINKS = new Set(["features/chat/markdown-file-link.tsx"]);
    const hand = /cursor:\s*(?:[^,;\n}]*\?\s*)?["']?pointer\b/;
    const hits: string[] = [];
    for (const abs of colorFiles) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (LINKS.has(rel) || rel === "ui/theme/globals.css") continue;
      if (hand.test(readFileSync(abs, "utf8"))) hits.push(rel);
    }
    expect(hits).toEqual([]);
    const css = readFileSync(path.join(SRC, "ui/theme/globals.css"), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      ""
    );
    const handSelectors = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => /cursor:\s*pointer\s*;/.test(body ?? ""))
      .map(([, selector]) => (selector ?? "").trim());
    expect(handSelectors).toEqual(["a[href]"]);
  });

  it("reads reduced motion, spinners and row hover from their one owner", () => {
    const hits: string[] = [];
    const hoverFill =
      /background(?:Color)?:(?:(?!\n\s*[a-zA-Z]+: )[\s\S])*?\b(?:hovered|isHovered)\b/;
    // Card-sized fills that animate with the card's lift; rows use `.cx-hover-row`.
    const HOVER_FILL_BASELINE = new Set(["features/welcome/WelcomeSpaceCard.tsx"]);
    const hoverHits = new Set<string>();
    for (const abs of sources(SRC)) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      const text = readFileSync(abs, "utf8");
      if (
        rel !== "ui/accessibility/prefers-reduced-motion.ts" &&
        /matchMedia\([^)]*prefers-reduced-motion/.test(text)
      ) {
        hits.push(`${rel}: reduced-motion query (use ui/accessibility/prefers-reduced-motion)`);
      }
      if (rel !== "ui/primitives/Spinner.tsx" && /cx-spinner/.test(text)) {
        hits.push(`${rel}: raw cx-spinner (use Spinner)`);
      }
      if (/^(features|app)\//.test(rel) && hoverFill.test(text)) hoverHits.add(rel);
    }
    expect(hits).toEqual([]);
    expect([...hoverHits].sort()).toEqual([...HOVER_FILL_BASELINE]);
  });

  it("pins the motion roles to Swift MokunMotion and mirrors them as CSS variables", () => {
    const swift = readFileSync(
      path.resolve(SRC, "../../../packages/swift-gui/Mokun/App/MokunFonts.swift"),
      "utf8"
    );
    // quick / standard / fade are contract steps: the Mac reads them from the generated tokens.
    const generated = readFileSync(
      path.resolve(SRC, "../../../packages/swift-gui/Mokun/App/MokunMotion+Tokens.generated.swift"),
      "utf8"
    );
    const ms = (pattern: RegExp, source = swift): number =>
      Math.round(Number(pattern.exec(source)?.[1] ?? Number.NaN) * 1000);
    const step = (name: string): number =>
      ms(new RegExp(`static let ${name}Duration: TimeInterval = ([\\d.]+)`), generated);
    expect(motionDuration).toEqual({
      quick: step("quick"),
      standard: step("standard"),
      pop: ms(/static var pop: Animation\? \{[^}]*response: ([\d.]+)/),
      fade: step("fade"),
      fill: ms(/static var fill: Animation\? \{[^}]*duration: ([\d.]+)/),
      pulse: ms(/static var pulse: Animation\? \{[^}]*duration: ([\d.]+)/),
      breathe: ms(/static var breathe: Animation\? \{[^}]*duration: ([\d.]+)/)
    });
    const css = readFileSync(path.join(SRC, "ui/theme/globals.css"), "utf8");
    for (const [role, value] of Object.entries(motion)) {
      if (role === "none") continue;
      expect(value.startsWith(`${motionDuration[role as keyof typeof motionDuration]}ms `)).toBe(
        true
      );
      expect(css).toContain(`--mokun-motion-${role}: ${value};`);
      expect(css).toContain(
        `--mokun-duration-${role}: ${motionDuration[role as keyof typeof motionDuration]}ms;`
      );
    }
    for (const [name, value] of Object.entries(motionCycle)) {
      expect(css).toContain(`--mokun-cycle-${name}: ${value}ms;`);
    }
  });

  it("keeps literal millisecond durations out of CSS", () => {
    // Durations come from the `--mokun-duration-*` / `--mokun-cycle-*` variables declared once in
    // globals.css :root; the desk pet's art keeps its own timings.
    const hits: string[] = [];
    for (const abs of colorFiles) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (!rel.endsWith(".css") || ART_FILES.has(rel) || TOKEN_FILES.has(rel)) continue;
      let text = readFileSync(abs, "utf8");
      if (rel === "ui/theme/globals.css") text = text.replace(/:root \{[^}]*\}/, "");
      for (const match of text.matchAll(/\b[1-9]\d*ms\b/g)) hits.push(`${rel}: ${match[0]}`);
    }
    expect(hits).toEqual([]);
  });

  it("keeps spacing on the shared scale and text sizes on the Swift step list", () => {
    // Swift `MokunSpace.scale` / `MokunType.textScale` own both lists; the
    // Mac twin of this ratchet lives in swift-client-boundary.inventory.test.ts.
    const swift = readFileSync(
      path.resolve(SRC, "../../../packages/swift-gui/Mokun/App/MokunFonts.swift"),
      "utf8"
    );
    const swiftScale = (name: string): number[] =>
      (new RegExp(`static let ${name}: \\[CGFloat\\] = \\[([^\\]]+)\\]`).exec(swift)?.[1] ?? "")
        .split(",")
        .map((v) => Number(v.trim()));
    expect([...spaceScale]).toEqual(swiftScale("scale"));
    expect([...textSizeScale]).toEqual(swiftScale("textScale"));

    const space = new Set<number>(spaceScale);
    const spaceMax = Math.max(...spaceScale);
    const KEYS =
      "(?:padding|paddingTop|paddingBottom|paddingLeft|paddingRight|paddingInline|paddingBlock|paddingInlineStart|paddingInlineEnd|margin|marginTop|marginBottom|marginLeft|marginRight|marginInline|marginBlock|gap|rowGap|columnGap)";
    const numeric = new RegExp(`${KEYS}: (\\d+(?:\\.\\d+)?)(?=\\s*[,}\\n])`, "g");
    const shorthand = new RegExp(`${KEYS}: "([^"$]+)"`, "g");
    const hits: string[] = [];
    for (const abs of files) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (!/^(features|ui|app)\//.test(rel) || rel === "ui/theme/tokens.ts") continue;
      const source = readFileSync(abs, "utf8");
      for (const match of source.matchAll(numeric)) {
        const value = Number(match[1]);
        if (!space.has(value) && value <= spaceMax) hits.push(`${rel}: ${match[0]}`);
      }
      for (const match of source.matchAll(shorthand)) {
        for (const px of (match[1] ?? "").matchAll(/(?<![\d.$])(\d+(?:\.\d+)?)px/g)) {
          const value = Number(px[1]);
          if (!space.has(value) && value <= spaceMax) hits.push(`${rel}: ${match[0]}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("keeps corner radii on the Swift MokunRadius names and tokens, not literals", () => {
    const swift = readFileSync(
      path.resolve(SRC, "../../../packages/swift-gui/Mokun/App/MokunFonts.swift"),
      "utf8"
    );
    const block = /enum MokunRadius \{([\s\S]*?)\n\}/.exec(swift)?.[1] ?? "";
    const swiftRadii = Object.fromEntries(
      [...block.matchAll(/static let (\w+): CGFloat = (\d+)/g)].map((m) => [m[1], Number(m[2])])
    );
    expect(Object.keys(swiftRadii).length).toBeGreaterThan(10);
    // Every Swift radius exists in Tauri under the same name and value; the
    // only Tauri-only radius is `pill` (CSS has no `Capsule`).
    expect({ ...radii, pill: undefined }).toMatchObject({ ...swiftRadii, pill: undefined });
    expect(Object.keys(radii).filter((k) => !(k in swiftRadii))).toEqual(["pill"]);

    const hits: string[] = [];
    for (const abs of [...files, ...sources(path.join(SRC, "ui"))]) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (TOKEN_FILES.has(rel) || ART_FILES.has(rel) || rel === "features/editor/editor-theme.ts") {
        continue;
      }
      for (const match of readFileSync(abs, "utf8").matchAll(
        /(?<![A-Za-z])borderRadius: (\d+(?:\.\d+)?)(?=\s*[,}\n])/g
      )) {
        if (Number(match[1]) !== 0) hits.push(`${rel}: ${match[0]}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("styles text by role: no literal font size, weight, px line height or tracking", () => {
    // Mac twin: "keeps Mac text on named roles" (swift-client-boundary.inventory.test.ts).
    // `typeScale.*` names the size, `weights.*` the weight, `lineHeights.*` / `roleStyle`
    // the line height, a role's `tracking` the letter spacing; titles spread `roleStyle(...)`.
    const PATTERNS: [string, RegExp][] = [
      ["fontSize", /\bfontSize(?:: |=\{)\d/g],
      ["fontWeight", /\bfontWeight(?:: |=\{)[^,\n]*?\b[1-9]00\b/g],
      ["lineHeight", /\blineHeight: ["'`]\d+(?:\.\d+)?px["'`]/g],
      ["letterSpacing", /\bletterSpacing: -?\d/g]
    ];
    const hits: string[] = [];
    for (const abs of [...files, ...sources(path.join(SRC, "ui"))]) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (ART_FILES.has(rel) || TOKEN_FILES.has(rel)) continue;
      const source = readFileSync(abs, "utf8");
      for (const [name, pattern] of PATTERNS)
        for (const match of source.matchAll(pattern)) hits.push(`${rel}: ${name} ${match[0]}`);
    }
    expect(hits).toEqual([]);
    expect([...textSizeScale]).toEqual(
      [...new Set(Object.values(textRoles).map((role) => role.size))].sort((a, b) => a - b)
    );
  });

  it("names glyph and tile sizes by role, not by number", () => {
    // Mac twin: "keeps Mac glyph and system font sizes on the shared scales"
    // (swift-client-boundary.inventory.test.ts). 8 px carets and 18 / 19 px
    // tile glyphs drifted off the scale; a literal glyph size must be an
    // `iconSizes` role (glyphs) or `tileSizes` step (tiles and toolbar buttons).
    const GLYPH =
      /<(?:PhosphorGlyph|Icon|IconTile|IconChip|ToolbarButton|ProjectBadge|ProviderIcon|SubAgentStatusGlyph)\b[^>]*?\b(?:size|glyphSize)=\{\d|\bglyphSize: \d/g;
    const hits: string[] = [];
    for (const abs of [...files, ...sources(path.join(SRC, "ui"))]) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (ART_FILES.has(rel)) continue;
      const source = readFileSync(abs, "utf8");
      for (const match of source.matchAll(GLYPH)) hits.push(`${rel}: ${match[0]}`);
    }
    expect(hits).toEqual([]);
  });

  it("draws no hand-made rule: a Divider, a PaneHeader divider or a shrinking baseline", () => {
    // Swift twin: `MokunDivider` in swift-client-boundary.inventory.test.ts. The primitives
    // under ui/ own the line; a `height: 1` fill or a 1px `borderTop`/`borderBottom` elsewhere
    // is debt that only shrinks (a stale row fails too).
    const BASELINE: Record<string, number> = {
      "features/chat/CanvasActionButtons.tsx": 1,
      "features/chat/CanvasChanges.tsx": 1,
      "features/chat/CanvasMedia.tsx": 1,
      "features/chat/CanvasPageBars.tsx": 1,
      "features/chat/CanvasTable.tsx": 2,
      "features/chat/CompactionDivider.tsx": 1,
      "features/chat/FileMentionMenu.tsx": 1,
      "features/chat/InlineWidget.tsx": 1,
      "features/chat/MarkdownBlocks.tsx": 2,
      "features/chat/MathBlock.tsx": 1,
      "features/chat/OutlineRows.tsx": 1,
      "features/design/DesignBoard.tsx": 1,
      "features/design/DesignHistoryBanner.tsx": 1,
      "features/design/DesignMotionBar.tsx": 1,
      "features/design/DesignProjectsView.tsx": 1,
      "features/design/DesignSystemSetup.tsx": 1,
      "features/editor/EditorChrome.tsx": 1,
      "features/editor/EditorPreviews.tsx": 1,
      "features/editor/editor-theme.ts": 2,
      "features/mcp/McpServerRows.tsx": 1,
      "features/shell/Sidebar.tsx": 2
    };
    const fillThenRule = /height: 1,[^}]{0,160}?background:|background:[^}]{0,160}?height: 1,/g;
    const borderRule = /border(?:Top|Bottom): [`"']1px/g;
    const found: Record<string, number> = {};
    for (const abs of files) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      const text = readFileSync(abs, "utf8");
      const count = (text.match(fillThenRule)?.length ?? 0) + (text.match(borderRule)?.length ?? 0);
      if (count > 0) found[rel] = count;
    }
    expect(found).toEqual(BASELINE);
  });

  it("keeps control heights on the shared scale", () => {
    // Swift twin in swift-client-boundary.inventory.test.ts (MokunControlSize.scale).
    const scale = new Set<number>(controlHeightScale);
    const hits: string[] = [];
    for (const abs of files) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (ART_FILES.has(rel) || rel.endsWith("ui/primitives/Switch.tsx")) continue;
      for (const match of readFileSync(abs, "utf8").matchAll(
        /(?<![A-Za-z])(?:height|minHeight): (\d+(?:\.\d+)?)(?=\s*[,}\n])/g
      )) {
        const value = Number(match[1]);
        if (value > 19 && value < 35 && !scale.has(value)) hits.push(`${rel}: ${match[0]}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("keeps uppercase to the Eyebrow primitive", () => {
    // Mac twin: "keeps Mac eyebrow letter-spacing in the label owner and chips in the chip owner"
    // (swift-client-boundary.inventory.test.ts). A caption above a group is an `<Eyebrow>`.
    const hits: string[] = [];
    for (const abs of [...files, ...sources(path.join(SRC, "ui"))]) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (rel === "ui/primitives/Eyebrow.tsx") continue;
      if (/textTransform: "uppercase"/.test(readFileSync(abs, "utf8"))) hits.push(rel);
    }
    expect(hits).toEqual([]);
  });

  it("builds a pill with padding only in the chip primitives (baseline leftovers)", () => {
    // `borderRadius: radii.pill` beside a padding is a hand-built chip: use `<Chip>` / `chipStyle`.
    // Shrink-only: a row that no longer matches must leave the baseline.
    const BASELINE = new Set(
      `chat/ChatTimeline chat/Citations chat/ComposerDock chat/ComposerDockNotices
        chat/FollowUpChips design/DesignChoiceChip
        mcp/McpServerRows memory/MemoryFilterBar memory/MemoryViewRows 
        shell/InstructionChip shell/ShellModal shell/SurfaceModeSwitcher
        skills/SkillDetailView skills/SkillsView
        welcome/WelcomeRecentSpaceRow welcome/WelcomeSpaceCard`
        .split(/\s+/)
        .map((row) => `features/${row}.tsx`)
    );
    const PRIMITIVES = new Set(["ui/primitives/MenuTileRow.tsx", "ui/primitives/Switch.tsx"]);
    const hits: string[] = [];
    const seen = new Set<string>();
    for (const abs of [...files, ...sources(path.join(SRC, "ui"))]) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (PRIMITIVES.has(rel)) continue;
      const lines = readFileSync(abs, "utf8").split("\n");
      const pill = lines.some(
        (line, i) =>
          line.includes("borderRadius: radii.pill") &&
          /\bpadding(?:Inline|Block|Left|Right)?\b/.test(
            lines.slice(Math.max(0, i - 8), i + 9).join("\n")
          )
      );
      if (!pill) continue;
      if (BASELINE.has(rel)) seen.add(rel);
      else hits.push(rel);
    }
    expect(hits).toEqual([]);
    expect([...BASELINE].filter((row) => !seen.has(row))).toEqual([]);
  });

  it("sizes a <Button> only by a ButtonSize step, never by a style of its own", () => {
    // Save carried a hand-set 36 px next to buttons at 28 and 32 and read
    // as a different control. A step (`size`) owns height, padding and type;
    // `width` and `flexShrink` stay layout.
    const SIZE_KEYS = new Set([
      "minHeight",
      "height",
      "padding",
      "paddingInline",
      "paddingBlock",
      "paddingLeft",
      "paddingRight",
      "paddingTop",
      "paddingBottom",
      "fontSize",
      "minWidth"
    ]);
    const hits: string[] = [];
    for (const abs of files) {
      if (!abs.endsWith(".tsx")) continue;
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (rel.endsWith("ui/primitives/Button.tsx")) continue;
      const sf = ts.createSourceFile(
        abs,
        readFileSync(abs, "utf8"),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX
      );
      const visit = (node: ts.Node): void => {
        if (
          (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
          node.tagName.getText() === "Button"
        ) {
          for (const attr of node.attributes.properties) {
            if (!ts.isJsxAttribute(attr) || attr.name.getText() !== "style") continue;
            const expression = attr.initializer;
            if (
              !expression ||
              !ts.isJsxExpression(expression) ||
              !expression.expression ||
              !ts.isObjectLiteralExpression(expression.expression)
            )
              continue;
            for (const property of expression.expression.properties) {
              if (ts.isPropertyAssignment(property) && SIZE_KEYS.has(property.name.getText())) {
                const { line } = sf.getLineAndCharacterOfPosition(property.getStart());
                hits.push(`${rel}:${line + 1} ${property.getText()}`);
              }
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    expect(hits).toEqual([]);
  });

  it("fills a pressable control with the accent only through the raised surface", () => {
    // A filled accent button is raised (`<Button variant="primary">`, `accentSurface`), like
    // Swift `MokunAccentFill`. A flat solid apricot is a mark (dot, number, progress) and is
    // never the face of a <button> or role="button": not inline, not through a local style
    // helper. Tints (`withAlpha(palette.accent, …)`) are neither and stay free.
    const SOLID = new Set(["accent", "accentFill"]);
    const solidIn = (value: ts.Node): boolean => {
      if (ts.isCallExpression(value)) return solidIn(value.expression);
      if (ts.isPropertyAccessExpression(value) && SOLID.has(value.name.text)) return true;
      let found = false;
      ts.forEachChild(value, (child) => {
        found ||= solidIn(child);
      });
      return found;
    };
    const solidFills = (literal: ts.ObjectLiteralExpression): ts.PropertyAssignment[] =>
      literal.properties.filter(
        (property): property is ts.PropertyAssignment =>
          ts.isPropertyAssignment(property) &&
          ["background", "backgroundColor"].includes(property.name.getText()) &&
          solidIn(property.initializer)
      );
    const hits: string[] = [];
    for (const abs of files) {
      if (!abs.endsWith(".tsx")) continue;
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      const sf = ts.createSourceFile(
        abs,
        readFileSync(abs, "utf8"),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX
      );
      const helpers = new Map<string, ts.Node>();
      const collect = (node: ts.Node): void => {
        if (ts.isFunctionDeclaration(node) && node.name) helpers.set(node.name.text, node);
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
          helpers.set(node.name.text, node.initializer);
        ts.forEachChild(node, collect);
      };
      collect(sf);
      const literalsOf = (node: ts.Node): ts.ObjectLiteralExpression[] => {
        const out: ts.ObjectLiteralExpression[] = [];
        const walk = (child: ts.Node): void => {
          if (ts.isObjectLiteralExpression(child)) out.push(child);
          ts.forEachChild(child, walk);
        };
        walk(node);
        return out;
      };
      const visit = (node: ts.Node): void => {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
          const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
          const pressable =
            node.tagName.getText() === "button" ||
            attrs.some(
              (attr) => attr.name.getText() === "role" && attr.initializer?.getText() === '"button"'
            );
          const style = attrs.find((attr) => attr.name.getText() === "style")?.initializer;
          if (pressable && style && ts.isJsxExpression(style) && style.expression) {
            const value = style.expression;
            const helper =
              ts.isCallExpression(value) && ts.isIdentifier(value.expression)
                ? helpers.get(value.expression.text)
                : undefined;
            for (const literal of literalsOf(helper ?? value)) {
              for (const property of solidFills(literal)) {
                const { line } = sf.getLineAndCharacterOfPosition(property.getStart());
                hits.push(`${rel}:${line + 1} ${property.getText()}`);
              }
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    expect(hits).toEqual([]);
  });

  it("animates through the motion roles, not literal durations", () => {
    // Swift `MokunMotion` twin; the OS window buttons and the pet are art.
    const hits: string[] = [];
    for (const abs of files) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (ART_FILES.has(rel)) continue;
      for (const match of readFileSync(abs, "utf8").matchAll(
        /["'`][a-z-]+ \d+(?:\.\d+)?m?s (?:ease|linear|cubic-bezier)[^"'`]*["'`]/g
      ))
        hits.push(`${rel}: ${match[0]}`);
    }
    expect(hits).toEqual([]);
  });

  it("keeps muted ink at full strength (no partial fade below WCAG AA)", () => {
    // Mirrors the Swift ratchet in swift-client-boundary.inventory.test.ts:
    // inkMuted already sits at the AA floor, a 0.7–0.99 fade pushes it below.
    const hits: string[] = [];
    for (const abs of files) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      for (const match of readFileSync(abs, "utf8").matchAll(
        /withAlpha\([\w.()]+?\.inkMuted, 0\.[7-9]\d*\)/g
      ))
        hits.push(`${rel}: ${match[0]}`);
    }
    expect(hits).toEqual([]);
  });

  it("uses the shared controls instead of native selects and retired twins", () => {
    const hits: string[] = [];
    for (const abs of files) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      const text = readFileSync(abs, "utf8");
      if (/<select\b/.test(text)) hits.push(`${rel}: <select> (use PopupMenuButton)`);
      if (/\bInspectorEmptyState\b/.test(text))
        hits.push(`${rel}: InspectorEmptyState (use EmptyState)`);
    }
    expect(hits).toEqual([]);
  });

  /**
   * Rows of chips, tabs and cards scroll sideways through `HorizontalStrip` (wheel mapping +
   * edge fade; Swift `MokunHorizontalStrip`). A raw `overflowX: "auto"` stays only where the
   * content is the thing being read. Shrink-only: a new, grown or stale row fails.
   */
  const RAW_HORIZONTAL_SCROLLERS: Readonly<Record<string, { count: number; reason: string }>> = {
    "features/chat/MarkdownBlocks.tsx": {
      count: 1,
      reason: "table body, content of the answer (edge fade via useStripFade, no wheel mapping)"
    },
    "features/chat/MarkdownCodeBlock.tsx": { count: 1, reason: "code lines" },
    "features/chat/HtmlSnippetBlock.tsx": { count: 1, reason: "code lines" },
    "features/chat/MathBlock.tsx": { count: 1, reason: "formula" },
    "features/chat/mermaid/DiagramCanvas.tsx": {
      count: 1,
      reason: "diagram with its own drag-pan and edge fades"
    },
    "features/inspector/ChangesFileDetail.tsx": { count: 1, reason: "diff lines" }
  };

  it("scrolls chip, tab and card rows through HorizontalStrip", () => {
    const found: Record<string, number> = {};
    for (const abs of [...files, ...sources(path.join(SRC, "ui"))]) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (rel === "ui/primitives/HorizontalStrip.tsx") continue;
      const count = [
        ...readFileSync(abs, "utf8").matchAll(/overflowX:\s*[^,\n]*"(?:auto|scroll)"/g)
      ].length;
      if (count > 0) found[rel] = count;
    }
    const expected = Object.fromEntries(
      Object.entries(RAW_HORIZONTAL_SCROLLERS).map(([rel, row]) => [rel, row.count])
    );
    expect(found).toEqual(expected);
  });

  /**
   * Sites that keep a bare `<input>` / `<textarea>` because the field is part of a
   * bespoke frame the primitives do not draw. Shrink-only: a new, grown or stale row fails.
   */
  const FIELD_BASELINE: Readonly<Record<string, { count: number; reason: string }>> = {
    "features/browser/BrowserAddressField.tsx": {
      count: 1,
      reason: "address bar combobox drawn by the browser toolbar frame"
    },
    "features/browser/BrowserPageView.tsx": {
      count: 1,
      reason: "visually hidden keystroke sink, not a visible field"
    },
    "features/chat/ComposerQueueList.tsx": {
      count: 1,
      reason: "inline edit inside a queued-message row"
    },
    "features/chat/ComposerTextArea.tsx": {
      count: 1,
      reason: "the composer input, drawn by the composer card"
    },
    "features/chat/EmailDraftBody.tsx": {
      count: 1,
      reason: "document-like draft body, chromeless until focused"
    },
    "features/chat/EmailDraftCard.tsx": {
      count: 1,
      reason: "header lines of the draft card, chromeless"
    },
    "features/chat/PlanApprovalCard.tsx": {
      count: 1,
      reason: "feedback field inside the inline prompt well"
    },
    "features/chat/TranscriptFindBar.tsx": {
      count: 1,
      reason: "find bar frame with match counter and step buttons"
    },
    "features/design/DesignCommentComposer.tsx": {
      count: 1,
      reason: "borderless comment field inside the select card"
    },
    "features/design/DesignComposerCard.tsx": {
      count: 1,
      reason: "brief input inside the design composer card"
    },
    "features/design/DesignTreeRows.tsx": {
      count: 1,
      reason: "inline rename on a tree row, sized to the row"
    },
    "features/inspector/ExplorerInlineInput.tsx": {
      count: 1,
      reason: "inline rename / new-file row in the file tree"
    },
    "features/interactions/UserInputAnswerRow.tsx": {
      count: 1,
      reason: "answer field inside the inline prompt well"
    },
    "features/search/PaletteCard.tsx": {
      count: 1,
      reason: "borderless combobox header of the search palette and Go to file"
    },
    "features/sessions/SessionListRow.tsx": {
      count: 1,
      reason: "inline rename on a session row, sized to the row"
    }
  };
  const TEXT_INPUT_TYPES = new Set(["text", "search", "password", "url", "email", "tel"]);

  function bareFieldSites(abs: string): number {
    const sf = ts.createSourceFile(
      abs,
      readFileSync(abs, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    );
    let count = 0;
    const visit = (node: ts.Node): void => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText();
        if (tag === "textarea") count += 1;
        if (tag === "input") {
          const type = node.attributes.properties.find(
            (attr): attr is ts.JsxAttribute =>
              ts.isJsxAttribute(attr) && attr.name.getText() === "type"
          );
          const init = type?.initializer;
          if (!type) count += 1;
          else if (init && ts.isStringLiteral(init) && TEXT_INPUT_TYPES.has(init.text)) count += 1;
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    return count;
  }

  it("draws every text field, text area and search field through the field primitives", () => {
    const found: Record<string, number> = {};
    for (const abs of ["features", "app", "ui"].flatMap((root) => sources(path.join(SRC, root)))) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (rel === "ui/primitives/TextField.tsx") continue;
      const count = bareFieldSites(abs);
      if (count > 0) found[rel] = count;
    }
    const baseline = Object.fromEntries(
      Object.entries(FIELD_BASELINE).map(([file, entry]) => [file, entry.count])
    );
    expect(found).toEqual(baseline);
  });
});

describe("sidebar selected row fill", () => {
  it("is a raised card in the sheet's tone, apart from the ground", () => {
    for (const mode of ["light", "dark"] as const) {
      const palette = paletteFor(mode);
      const derived = sidebarDerivedColors(palette);
      expect(derived.selectedRowFill).toBe("var(--mokun-panel-background)");
      expect(palette.panelBackground).not.toBe(palette.sidebarBackground);
      const card = selectedRowCardStyle(derived, true);
      expect(card.background).toBe(derived.selectedRowFill);
      expect(card.boxShadow).toBe(
        `inset 0 0 0 1px ${derived.selectedRowStroke}, ${elevation("raised")}`
      );
      expect(selectedRowCardStyle(derived, true, "ring").boxShadow).toMatch(/^ring, inset/);
      expect(selectedRowCardStyle(derived, false)).toEqual({
        background: undefined,
        boxShadow: "none"
      });
    }
  });
});
