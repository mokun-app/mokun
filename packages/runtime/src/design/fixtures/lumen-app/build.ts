import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * An invented product ("Lumen Tasks") for the native importer's tests: a React
 * client and a SwiftUI client in one repo that declare the same token set,
 * with and without a parity test reading both, and with a web palette that
 * disagrees. The SwiftUI side has a button and a row that other views share,
 * a previewed chrome piece that is native only, a screen nothing shares, a
 * view from outside the codebase, a test target that must be left alone and a
 * snapshot-test picture. Structure only; none of it is real product code.
 */

const LIGHT = {
  canvas: "#F4EFE6",
  surface: "#FBF8F2",
  ink: "#2B2A33",
  accent: "#3E63DD",
  accentInk: "#FFFFFF",
  border: "#D9D2C3",
  danger: "#B3412F"
} as const;

const DARK = {
  canvas: "#14161C",
  surface: "#1D2028",
  ink: "#ECE9E1",
  accent: "#7C99F5",
  accentInk: "#10131A",
  border: "#363A46",
  danger: "#E8806E"
} as const;

const RADII = { row: 10, card: 16 } as const;
const SPACE = { xs: 4, sm: 8, md: 12, lg: 16 } as const;
const TYPE = { body: 15, caption: 12 } as const;

/** A 1x1 PNG, the smallest valid picture. */
export const PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);

const rgb = (hex: string): string =>
  [1, 3, 5].map((at) => (Number.parseInt(hex.slice(at, at + 2), 16) / 255).toFixed(3)).join(", ");

const swiftColor = (hex: string): string => {
  const [red, green, blue] = rgb(hex).split(", ");
  return `Color(red: ${red}, green: ${green}, blue: ${blue})`;
};

function swiftTheme(webLooksDifferent: boolean): string {
  const members = (Object.keys(LIGHT) as Array<keyof typeof LIGHT>)
    .map(
      (name) =>
        `    static let ${name} = pair(\n        light: ${swiftColor(LIGHT[name])},\n        dark: ${swiftColor(DARK[name])}\n    )`
    )
    .join("\n");
  const lengths = (name: string, values: Record<string, number>): string =>
    `enum ${name} {\n${Object.entries(values)
      .map(([key, value]) => `    static let ${key}: CGFloat = ${value}`)
      .join("\n")}\n}`;
  void webLooksDifferent;
  return `import SwiftUI

enum LumenTheme {
    private static func pair(light: Color, dark: Color) -> Color {
        Color(light: light, dark: dark)
    }
${members}
}

${lengths("LumenRadius", RADII)}

${lengths("LumenSpace", SPACE)}

${lengths("LumenType", TYPE)}

enum LumenSheet {
    /// Only the native client draws a grabber.
    static let grabber: CGFloat = 36
    static let grabberTint = Color(white: 0.5).opacity(0.4)
}
`;
}

function webTokens(other: boolean): string {
  const light = other
    ? { ...LIGHT, canvas: "#FFFFFF", surface: "#EEEEEE", ink: "#000000", accent: "#FF0000" }
    : LIGHT;
  const pairs = (palette: Record<string, string>): string =>
    Object.entries(palette)
      .map(([key, value]) => `  ${key}: "${value}"`)
      .join(",\n");
  const numbers = (values: Record<string, number>): string =>
    Object.entries(values)
      .map(([key, value]) => `  ${key}: ${value}`)
      .join(",\n");
  return `export const lightPalette = {\n${pairs(light)}\n} as const;

export const darkPalette = {\n${pairs(DARK)}\n} as const;

export const radii = {\n${numbers(RADII)}\n} as const;

export const space = {\n${numbers(SPACE)}\n} as const;

export const typeScale = {\n${numbers(TYPE)}\n} as const;
`;
}

const PARITY_TEST = `import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { lightPalette } from "./tokens";

describe("tokens", () => {
  it("matches the iOS theme", () => {
    const swift = readFileSync("../../../ios/Lumen/Theme/LumenTheme.swift", "utf8");
    expect(swift).toContain(lightPalette.ink.slice(1, 3));
  });
});
`;

const FILES: Readonly<Record<string, string>> = {
  "web/package.json": JSON.stringify(
    { name: "@lumen/web", version: "1.0.0", main: "./src/index.ts" },
    null,
    2
  ),
  "web/src/index.ts": `export { Chip } from "./components/Chip";\n`,
  "web/src/components/Chip.tsx": `export function Chip({ label }: { label: string }) {
  return <span className="chip">{label}</span>;
}
`,
  "ios/Lumen/Components/PrimaryButton.swift": `import SwiftUI

public struct PrimaryButton: View {
    public let title: String
    public var icon: String = "plus"
    public var style: Style = .filled

    public enum Style { case filled, outline }

    public var body: some View {
        HStack(spacing: LumenSpace.sm) {
            Image(systemName: icon)
            Text(title)
                .font(.system(size: LumenType.body, weight: .semibold))
        }
        .foregroundStyle(LumenTheme.accentInk)
        .padding(.horizontal, LumenSpace.lg)
        .padding(.vertical, LumenSpace.md)
        .background(LumenTheme.accent)
        .clipShape(RoundedRectangle(cornerRadius: LumenRadius.row, style: .continuous))
        .onTapGesture { }
    }
}

#Preview {
    PrimaryButton(title: "Add task")
}
`,
  "ios/Lumen/Components/Badge.swift": `import SwiftUI

struct Badge: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.system(size: LumenType.caption))
            .foregroundStyle(LumenTheme.danger)
            .padding(.horizontal, LumenSpace.sm)
            .padding(.vertical, LumenSpace.xs)
            .overlay(Capsule().stroke(LumenTheme.danger, lineWidth: 1))
    }
}
`,
  "ios/Lumen/Components/TaskRow.swift": `import SwiftUI

struct TaskRow: View {
    let title: String
    var due: String?
    @State private var hovering = false

    var body: some View {
        VStack(alignment: .leading, spacing: LumenSpace.xs) {
            HStack {
                Text(title)
                    .foregroundStyle(LumenTheme.ink)
                Spacer()
                Badge(text: "Today")
            }
            Divider()
        }
        .padding(LumenSpace.md)
        .background(LumenTheme.surface)
        .cornerRadius(LumenRadius.card)
        .shadow(color: LumenTheme.ink.opacity(0.2), radius: 6, x: 0, y: 2)
        .blur(radius: 0)
    }
}

#Preview("Row") {
    TaskRow(title: "Water the ferns", due: "Friday")
}
`,
  "ios/Lumen/Components/ToolbarShelf.swift": `import SwiftUI

struct ToolbarShelf: View {
    var body: some View {
        ZStack {
            VisualEffectBackdrop()
            HStack(spacing: LumenSpace.md) {
                Badge(text: "3")
                PrimaryButton(title: "Share", icon: "square.and.arrow.up")
            }
            .padding(LumenSpace.sm)
        }
        .frame(height: 44)
        .background(LumenTheme.canvas)
        .overlay(RoundedRectangle(cornerRadius: LumenRadius.card).stroke(LumenTheme.border, lineWidth: 1))
    }
}

#Preview {
    ToolbarShelf()
}
`,
  "ios/Lumen/Screens/HomeView.swift": `import SwiftUI

struct HomeView: View {
    var body: some View {
        VStack {
            TaskRow(title: "Home")
        }
    }
}
`,
  "ios/LumenTests/Views/SomeViewTests.swift": `import SwiftUI

struct TestOnlyView: View {
    var body: some View { Text("x") }
}
`,
  "ios/LumenTests/__Snapshots__/PrimaryButton.png": ""
};

export interface LumenOptions {
  /** Write the test that reads the iOS theme next to the web tokens (default true). */
  parityTest?: boolean;
  /** The web palette declares other values for the same names (default false). */
  webDiffers?: boolean;
  /** Keep the snapshot picture of the primary button (default true). */
  snapshot?: boolean;
}

/** Writes the Lumen repo into `dir`. */
export function writeLumenApp(dir: string, options: LumenOptions = {}): void {
  const files: Record<string, string | Buffer> = { ...FILES };
  files["web/src/theme/tokens.ts"] = webTokens(options.webDiffers === true);
  files["ios/Lumen/Theme/LumenTheme.swift"] = swiftTheme(options.webDiffers === true);
  if (options.parityTest !== false) files["web/src/theme/tokens.test.ts"] = PARITY_TEST;
  if (options.snapshot !== false)
    files["ios/LumenTests/__Snapshots__/PrimaryButton.png"] = PIXEL_PNG;
  else delete files["ios/LumenTests/__Snapshots__/PrimaryButton.png"];
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, ...rel.split("/"));
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
}
