import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { codeAndNativeComponentFiles } from "./design-system-code-and-native.js";
import { parseComponentIndex } from "./design-system-components.js";
import { nativeComponentFiles } from "./design-system-native-components.js";
import { PIXEL_PNG, writeLumenApp, type LumenOptions } from "./fixtures/lumen-app/build.js";

const decode = (bytes: Uint8Array | undefined): string => new TextDecoder().decode(bytes);

function lumen(options: LumenOptions = {}): string {
  const dir = makeTempDirSync("mokun-lumen-");
  writeLumenApp(dir, options);
  return dir;
}

async function native(
  options: LumenOptions = {},
  extra: Parameters<typeof nativeComponentFiles>[0] extends infer T ? Partial<T> : never = {}
) {
  const out = await nativeComponentFiles({ root: lumen(options), ...extra });
  expect(out).not.toBeNull();
  return out!;
}

const tokenNames = (json: Record<string, unknown>): string[] =>
  Object.values(json).flatMap((family) =>
    ((family as { tokens: Array<{ name: string }> }).tokens ?? []).map((token) => token.name)
  );

describe("nativeComponentFiles on a React + SwiftUI product", () => {
  it("writes one recreation per library view and leaves screens and test targets out", async () => {
    const out = await native();
    expect(out.index.map((entry) => entry.title).sort()).toEqual([
      "Badge",
      "PrimaryButton",
      "TaskRow",
      "ToolbarShelf"
    ]);
    expect(out.index.every((entry) => entry.platform === "swiftui")).toBe(true);
    for (const entry of out.index) {
      expect(out.files.has(entry.html)).toBe(true);
      expect(out.files.has(entry.readme!)).toBe(true);
      expect(decode(out.files.get(entry.html))).toContain(`data-component="${entry.id}"`);
    }
  });

  it("records the Swift file each recreation mirrors and the token values it uses, in a catalog the readers accept", async () => {
    const out = await native();
    const round = parseComponentIndex(JSON.parse(decode(out.files.get("components.json"))));
    const button = round.find((entry) => entry.title === "PrimaryButton")!;
    expect(button.source).toBe("ios/Lumen/Components/PrimaryButton.swift");
    expect(button.props?.find((prop) => prop.name === "style")).toMatchObject({
      type: "Style",
      values: ["filled", "outline"]
    });
    expect(button.tokens).toContainEqual({
      name: "--accent",
      value: "#3e63dd",
      dark: "#7c99f5",
      declared: "LumenTheme.accent"
    });
    expect(button.tokens).toContainEqual(
      expect.objectContaining({ name: "--lg", value: "16px", declared: "LumenSpace.lg" })
    );
    expect(button.inputs?.map((input) => input.file)).toEqual([
      "ios/Lumen/Components/PrimaryButton.swift",
      "ios/Lumen/Theme/LumenTheme.swift"
    ]);
    const row = round.find((entry) => entry.title === "TaskRow")!;
    expect(row.inputs?.map((input) => input.file)).toContain("ios/Lumen/Components/Badge.swift");
  });

  it("uses the sample its #Preview gives and the token's value as the fallback of every var()", async () => {
    const out = await native();
    const button = decode(out.files.get("components/primary-button.html"));
    expect(button).toContain("Add task");
    expect(button).toContain("var(--accent, #3e63dd)");
    expect(button).toContain("var(--row, 10px)");
    expect(decode(out.files.get("components/primary-button.md"))).toContain('title: "Add task"');
  });

  it("takes the snapshot-test image as the reference picture and says so for the views without one", async () => {
    const out = await native();
    expect(out.files.get("components/primary-button.png")).toEqual(new Uint8Array(PIXEL_PNG));
    const notes = (title: string) =>
      out.index.find((entry) => entry.title === title)!.notes.join("\n");
    expect(notes("PrimaryButton")).toContain("reference picture: a snapshot-test image");
    expect(notes("TaskRow")).toContain("no reference picture taken");
    expect(out.pictures).toBe(1);
    expect(out.warnings).toMatchObject([
      { code: "native_components_no_picture", args: { count: 3, total: 4 } }
    ]);
  });

  it("still delivers every recreation when no picture exists anywhere", async () => {
    const out = await native({ snapshot: false });
    expect(out.index).toHaveLength(4);
    expect(out.pictures).toBe(0);
    expect(out.warnings[0]).toMatchObject({
      code: "native_components_no_picture",
      args: { count: 4 }
    });
    expect([...out.files.keys()].some((file) => file.endsWith(".png"))).toBe(false);
  });

  it("takes a picture from a renderer the caller supplies and fails open when it throws", async () => {
    const asked: string[] = [];
    const out = await native(
      { snapshot: false },
      {
        render: async ({ view, file }) => {
          asked.push(`${view}@${file}`);
          if (view === "Badge") throw new Error("no simulator");
          return view === "TaskRow" ? new Uint8Array(PIXEL_PNG) : null;
        }
      }
    );
    expect(asked).toContain("TaskRow@ios/Lumen/Components/TaskRow.swift");
    expect(out.files.has("components/task-row.png")).toBe(true);
    expect(out.files.has("components/badge.png")).toBe(false);
    expect(out.index).toHaveLength(4);
  });

  it("takes pictures from a folder the user names, matched to the view by file name", async () => {
    const pictures = makeTempDirSync("mokun-lumen-pictures-");
    writeFileSync(path.join(pictures, "Badge.png"), PIXEL_PNG);
    writeFileSync(path.join(pictures, "notes.png"), PIXEL_PNG);
    writeFileSync(path.join(pictures, "TaskRow.png"), "not a png");
    const out = await native({ snapshot: false }, { picturesDir: pictures });
    expect(out.files.has("components/badge.png")).toBe(true);
    expect(out.files.has("components/task-row.png")).toBe(false);
    expect(out.index.find((entry) => entry.title === "Badge")!.notes.join()).toContain("supplied");
  });
});

describe("shared tokens between a web and a native client", () => {
  it("makes one token set under the web client's names when a test reads both token files", async () => {
    const out = await native();
    expect(out.plan?.clients).toMatchObject([
      {
        file: "ios/Lumen/Theme/LumenTheme.swift",
        shared: true,
        tests: ["web/src/theme/tokens.test.ts"]
      }
    ]);
    const names = tokenNames(out.tokens!.json);
    expect(names).toContain("--accent");
    expect(names).not.toContain("--lumen-theme-accent");
    // Native only: no web counterpart, so it keeps a name of its own.
    expect(names).toContain("--lumen-sheet-grabber-tint");
    expect(new Set(names).size).toBe(names.length);
    const accent = (
      out.tokens!.json.color as { tokens: Array<{ name: string; usage: string }> }
    ).tokens.find((token) => token.name === "--accent")!;
    expect(accent.usage).toContain("LumenTheme.accent in ios/Lumen/Theme/LumenTheme.swift");
    expect(accent.usage).toContain("same value as web lightPalette.accent");
    expect(out.readme.join("\n")).toContain("shared with the web client");
  });

  it("decides from identical values alone when there is no parity test", async () => {
    const out = await native({ parityTest: false });
    expect(out.plan?.clients[0]).toMatchObject({ shared: true, tests: [] });
    expect(out.plan!.clients[0]!.agreeing).toBeGreaterThanOrEqual(12);
    expect(tokenNames(out.tokens!.json)).toContain("--accent");
  });

  it("keeps the tokens native when the web client's values differ and nothing ties the files", async () => {
    const out = await native({ parityTest: false, webDiffers: true });
    expect(out.plan?.clients[0]).toMatchObject({ shared: false });
    const names = tokenNames(out.tokens!.json);
    expect(names).toContain("--lumen-theme-accent");
    expect(names).not.toContain("--accent");
    expect(out.readme.join("\n")).toContain("native only");
  });

  it("flags a token whose value differs from the web client's when a test ties the two files", async () => {
    const out = await native({ webDiffers: true });
    expect(out.plan?.clients[0]).toMatchObject({ shared: true });
    const accent = out.plan!.tokens.find((entry) => entry.token.name === "accent")!;
    expect(accent).toMatchObject({ status: "differs", cssName: "--lumen-theme-accent" });
    const color = out.tokens!.json.color as { tokens: Array<{ name: string; usage: string }> };
    expect(color.tokens.find((token) => token.name === "--lumen-theme-accent")!.usage).toContain(
      "differs from web lightPalette.accent (#ff0000)"
    );
  });

  it("writes tokens.css with the dark values the code declares", async () => {
    const css = decode((await native()).files.get("tokens.css"));
    expect(css).toContain("--accent: #3e63dd;");
    expect(css).toMatch(/prefers-color-scheme: dark[\s\S]*--accent: #7c99f5;/);
    expect(css).toContain("--row: 10px;");
  });

  it("types a number by what the components use it for", async () => {
    const out = await native();
    const space = out.tokens!.json.spacing as { tokens: Array<{ name: string; value: string }> };
    expect(space.tokens.find((token) => token.name === "--md")?.value).toBe("12px");
    const radius = out.tokens!.json.radius as { tokens: Array<{ name: string }> };
    expect(radius.tokens.map((token) => token.name).sort()).toEqual(["--card", "--row"]);
  });
});

describe("codeAndNativeComponentFiles", () => {
  it("puts the React and the SwiftUI components of one repo in one catalog and one token set", async () => {
    const root = lumen();
    const web = path.join(root, "web");
    mkdirSync(path.join(web, "src", "theme"), { recursive: true });
    writeFileSync(
      path.join(web, "src", "theme", "light.css"),
      ":root { --accent: #3e63dd; --ink: #2b2a33; }\n.chip { color: var(--ink); background: var(--accent); }\n"
    );
    const out = await codeAndNativeComponentFiles({ root, toolchain: null });
    expect(out).not.toBeNull();
    const ids = out!.index.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(out!.index.some((entry) => entry.platform === undefined)).toBe(true);
    expect(out!.index.filter((entry) => entry.platform === "swiftui")).toHaveLength(4);
    const catalog = parseComponentIndex(JSON.parse(decode(out!.files.get("components.json"))));
    expect(catalog).toHaveLength(out!.index.length);
    const tokens = JSON.parse(decode(out!.files.get("tokens.json"))) as Record<
      string,
      { tokens: Array<{ name: string; usage: string }> }
    >;
    const names = tokenNames(tokens);
    expect(new Set(names).size).toBe(names.length);
    const accent = tokens.color!.tokens.find((token) => token.name === "--accent")!;
    expect(accent.usage).toContain("also LumenTheme.accent");
    expect(out!.readme).toContain("SwiftUI views are listed");
  });

  it("gives a native view its own id when a web component already has the name", async () => {
    const root = lumen();
    writeFileSync(
      path.join(root, "web", "src", "components", "Badge.tsx"),
      "export function Badge() { return <b>x</b>; }\n"
    );
    writeFileSync(
      path.join(root, "web", "src", "index.ts"),
      `export { Chip } from "./components/Chip";\nexport { Badge } from "./components/Badge";\n`
    );
    const out = await codeAndNativeComponentFiles({ root, toolchain: null });
    const ids = out!.index.map((entry) => entry.id);
    expect(ids).toContain("badge");
    expect(ids).toContain("badge-swiftui");
  });

  it("is null for a repo with neither", async () => {
    expect(await nativeComponentFiles({ root: makeTempDirSync("mokun-empty-native-") })).toBeNull();
  });
});
