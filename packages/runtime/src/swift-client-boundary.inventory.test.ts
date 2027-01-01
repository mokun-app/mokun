/**
 * Phase 2C — Swift client boundary inventory (executable pins).
 * Views must not call HTTP or use MokunAPIService.shared as primary access;
 * tool rows read the runtime's presentation, never a tool-name table.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { swiftCode, walkSwift } from "./swift-source-test-support.js";
import { BUILTIN_TOOLS } from "./tools/agent-tools.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const SWIFT_VIEWS = path.join(REPO_ROOT, "packages/swift-gui/Mokun/Views");
const CHAT_PROJECT_STORE = path.join(REPO_ROOT, "packages/swift-gui/Mokun/ChatProjectStore.swift");

const SHARED_SERVICE = /MokunAPIService\.shared/;
const DIRECT_HTTP = /\bURLSession\b|\bURLRequest\s*\(/;

/** Mac app, Companion app + share extension, shared kit — every Swift 6 client source root. */
const SWIFT_CLIENT_SOURCE_ROOTS = [
  "packages/swift-gui/Mokun",
  "packages/ios-gui/MokunCompanion",
  "packages/ios-gui/MokunShare",
  "packages/MokunGUIKit/Sources"
].map((rel) => path.join(REPO_ROOT, rel));

/** Android app and library sources; their tests may name tools. */
const ANDROID_SOURCE_ROOTS = ["app", "client", "design", "kit", "speech"].map((module) =>
  path.join(REPO_ROOT, "packages/android-gui", module, "src/main")
);

function walkKotlin(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) return walkKotlin(abs);
    return entry.name.endsWith(".kt") ? [abs] : [];
  });
}

/**
 * Apple APIs whose callback runs off the main thread and whose block type is not
 * `@Sendable` in the SDK. A closure literal written inside a `@MainActor` type
 * then inherits MainActor isolation, and Swift 6 traps (`dispatch_assert_queue`)
 * the moment Apple enters it — a first-time TCC answer, the audio render thread,
 * Speech's result queue. Inline trailing closures at these call sites must say
 * `@Sendable` and hop to the main actor with plain values. Add an API here when
 * it joins that class.
 */
const OFF_MAIN_CALLBACK_CALL =
  /\b(requestAuthorization|installTap|recognitionTask|convert(?=\(to:))(?:\([^{}]*?\))?\s*\{(?!\s*@Sendable\b)/g;

const MAC_APP_ROOT = path.join(REPO_ROOT, "packages/swift-gui/Mokun");
const MAC_ACCESSIBILITY = "App/MokunAccessibility.swift";

const TOOL_NAMES: ReadonlySet<string> = new Set(BUILTIN_TOOLS.map((tool) => tool.function.name));
/** A file naming this many runtime tools in string literals holds a table of them. */
const TOOL_NAME_TABLE_MIN = 4;

/** The distinct runtime tool names a Swift source spells as whole string literals. */
function toolNameLiterals(source: string): string[] {
  const code = swiftCode(source).split("\n");
  const found = new Set<string>();
  source.split("\n").forEach((line, index) => {
    for (const match of line.matchAll(/"([a-z][a-z0-9_]*)"/g)) {
      if (TOOL_NAMES.has(match[1]!) && code[index]?.[match.index] === '"') found.add(match[1]!);
    }
  });
  return [...found].sort();
}

/** Source with string contents and line comments blanked, for brace counting. */
function codeOnly(line: string): string {
  return line.replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/\/\/.*$/, "");
}

/** Last line of the statement starting at `start`: balanced braces plus its `.modifier` chain. */
function statementEnd(lines: string[], start: number): number {
  let depth = 0;
  let i = start;
  while (i < lines.length) {
    const code = codeOnly(lines[i] ?? "");
    depth += (code.match(/[({[]/g) ?? []).length - (code.match(/[)}\]]/g) ?? []).length;
    if (depth <= 0) {
      let j = i + 1;
      while (j < lines.length && /^\s*(\/\/.*)?$/.test(lines[j] ?? "")) j++;
      if (j < lines.length && (lines[j] ?? "").trim().startsWith(".")) {
        i = j;
        depth = 0;
        continue;
      }
      return i;
    }
    i++;
  }
  return lines.length - 1;
}

function macStatements(starter: RegExp): { at: string; text: string }[] {
  const out: { at: string; text: string }[] = [];
  for (const dir of ["Views", "App"]) {
    for (const abs of walkSwift(path.join(MAC_APP_ROOT, dir))) {
      const rel = path.relative(MAC_APP_ROOT, abs);
      const lines = readFileSync(abs, "utf8").split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (!starter.test(codeOnly(lines[i] ?? ""))) continue;
        out.push({
          at: `${rel}:${i + 1}`,
          text: lines.slice(i, statementEnd(lines, i) + 1).join("\n")
        });
      }
    }
  }
  return out;
}

type Rgb = [number, number, number];

/** The generated palette (`design/tokens/palette.tokens.json`, kept fresh by palette-generate.test.mjs). */
function macThemeColors(): Map<string, { light: Rgb; dark: Rgb }> {
  const tokens = JSON.parse(
    readFileSync(path.join(REPO_ROOT, "design/tokens/palette.tokens.json"), "utf8")
  ) as Record<"light" | "dark", Record<string, { $value: { components: number[] } }>>;
  const colors = new Map<string, { light: Rgb; dark: Rgb }>();
  for (const [name, token] of Object.entries(tokens.light)) {
    const dark = tokens.dark[name]?.$value.components;
    if (dark) colors.set(name, { light: token.$value.components as Rgb, dark: dark as Rgb });
  }
  return colors;
}

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("Swift client boundary inventory (Phase 2)", () => {
  it("pins Views away from MokunAPIService.shared and direct HTTP", () => {
    const sharedHits: string[] = [];
    const httpHits: string[] = [];
    for (const abs of walkSwift(SWIFT_VIEWS)) {
      const text = readFileSync(abs, "utf8");
      const rel = path.relative(SWIFT_VIEWS, abs);
      if (SHARED_SERVICE.test(text)) sharedHits.push(rel);
      if (DIRECT_HTTP.test(text)) httpHits.push(rel);
    }
    expect(sharedHits).toEqual([]);
    expect(httpHits).toEqual([]);
  });

  it("keeps closures handed to off-main Apple callbacks out of MainActor isolation", () => {
    const hits: string[] = [];
    for (const root of SWIFT_CLIENT_SOURCE_ROOTS) {
      for (const abs of walkSwift(root)) {
        const text = readFileSync(abs, "utf8");
        for (const match of text.matchAll(OFF_MAIN_CALLBACK_CALL)) {
          const line = text.slice(0, match.index).split("\n").length;
          hits.push(`${path.relative(REPO_ROOT, abs)}:${line} ${match[1]}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("adds no tool-name table to any native client", () => {
    // The runtime's presentation words and draws a tool row; a client that maps tool names
    // to labels, icons or behaviour repeats it. Shrink-only: a new or stale row fails.
    const ALLOWED: Record<string, string> = {};
    const found: Record<string, string[]> = {};
    const sources = [
      ...SWIFT_CLIENT_SOURCE_ROOTS.map((root) => walkSwift(root)),
      ANDROID_SOURCE_ROOTS.flatMap((root) => walkKotlin(root))
    ];
    for (const files of sources) {
      expect(files.length).toBeGreaterThan(0);
      for (const abs of files) {
        const names = toolNameLiterals(readFileSync(abs, "utf8"));
        const rel = path.relative(REPO_ROOT, abs).split(path.sep).join("/");
        if (names.length >= TOOL_NAME_TABLE_MIN) found[rel] = names;
      }
    }
    expect(Object.keys(found).filter((rel) => !(rel in ALLOWED))).toEqual([]);
    expect(Object.keys(ALLOWED).filter((rel) => !(rel in found))).toEqual([]);
  });

  it("finds tool-name literals in Swift code, not in comments", () => {
    const table = `case "workspace_read", "workspace_create", "web_search", "web_fetch": return`;
    expect(toolNameLiterals(table)).toHaveLength(TOOL_NAME_TABLE_MIN);
    expect(toolNameLiterals(`// ${table}`)).toEqual([]);
  });

  it("finds tool-name literals in Kotlin code, not in comments or raw strings", () => {
    const table =
      'val labels = mapOf("workspace_read" to 1, "workspace_create" to 2, "web_search" to 3, "web_fetch" to 4)';
    expect(toolNameLiterals(table)).toHaveLength(TOOL_NAME_TABLE_MIN);
    expect(toolNameLiterals(`/* ${table} */`)).toEqual([]);
    expect(toolNameLiterals(`val help = """\n${table}\n"""`)).toEqual([]);
  });

  it("builds no step rail from transcript rows: the runtime sends the turn's", () => {
    const hits = walkSwift(path.join(REPO_ROOT, "packages/swift-gui/Mokun")).filter((abs) =>
      /\bfunc\s+\w*[Rr]econstruct\w*Step/.test(swiftCode(readFileSync(abs, "utf8")))
    );
    expect(hits.map((abs) => path.relative(REPO_ROOT, abs))).toEqual([]);
  });

  it("keeps project cleanup in the runtime and forbids the retired local deletion fallback", () => {
    const text = readFileSync(CHAT_PROJECT_STORE, "utf8");
    expect(text).toMatch(/try await api\.deleteProject/);
    expect(text).not.toContain("removeProjectFolderLocally");
    expect(text).not.toContain("requestRuntimeProjectDeletion");
  });

  it("keeps the Mac a reader of the runtime-owned chat project index", () => {
    // `packages/runtime/src/chat/chat-project-index.ts` is the one writer; a second
    // writer in the client once overwrote projects created by other clients.
    const text = readFileSync(CHAT_PROJECT_STORE, "utf8");
    expect(text).not.toMatch(/\.write\(to:|JSONEncoder\(\)|moveItem\(|copyItem\(|removeItem\(/);
  });

  it("keeps Mac chrome on the shared design tokens and controls", () => {
    // `App/MokunControls.swift` + `MokunTheme` own the look: caution is
    // `MokunTheme.warning`, success/danger/accent are theme colors, radii are
    // continuous, and stock AppKit-looking controls stay out of Mokun chrome.
    // Categorical tints (git status, file kinds) may still use system hues.
    const SEMANTIC_SYSTEM_COLOR = new RegExp(
      [
        String.raw`\bColor\.(orange|green|yellow|red|blue|purple|pink|teal|indigo|mint|cyan|brown|gray|black|white)\b`,
        String.raw`\bColor\((red:|\.sRGB|white:)`,
        String.raw`\bNSColor\((srgbRed|red):`,
        String.raw`foregroundStyle\(\.(orange|green|yellow|red|white|black)\)`,
        String.raw`NSColor\.(controlAccentColor|secondaryLabelColor|systemOrange|systemGreen|systemRed|systemYellow)\b`,
        String.raw`(?<![\w.])\.(black|white)\.opacity\(`,
        String.raw`colors: \[\.(black|white)\b`
      ].join("|")
    );
    // Whole-file exceptions: the file draws art or a palette, not chrome. Shadows and
    // scrims are never art — they read `MokunTheme.shadowInk` / `MokunTheme.scrim`.
    const COLOR_ART: Record<string, string> = {
      "Views/Chat/CompanionPetView.swift": "pet art",
      "App/ProjectAppearance.swift": "the user's project color table",
      "Views/Chat/TerminalScreenView.swift": "ANSI palette",
      "ViewModels/DesignCatalog.swift": "colors parsed from design content",
      "ViewModels/DesignEditStore.swift": "colors parsed from design content",
      "Views/Settings/SettingsView+Companion.swift": "pairing QR render, not chrome",
      "App/MokunAlert.swift": "white label on the danger fill",
      "Views/Chat/ToolInlineWidgetView.swift": "white check on a tone-colored marker",
      "Views/McpConnectorCatalogView.swift": "brand marks are drawn for a white tile",
      "Views/Design/DeckPresenterViews.swift": "slide letterbox is black by definition",
      "Views/Inspector/ArtifactTile.swift": "white label on a kind-tinted badge",
      "Views/Chat/MermaidBlock.swift": "diagram render canvas",
      "Views/Chat/MessageRows.swift": "sheen highlight and alpha mask",
      "Views/Chat/WorkActivityRows.swift": "sheen highlight",
      "App/MokunSkeleton.swift": "sheen highlight",
      "App/MokunToggleStyles.swift": "the switch knob is white by definition",
      "App/MokunControls+ButtonStyles.swift": "button gloss highlight",
      "Views/Design/DesignGeneratingCanvas.swift": "generating canvas light and mask",
      "Views/Design/DesignBlueprintGrid.swift": "alpha mask",
      "Views/Chat/CanvasNotebookView.swift": "ground of a plot drawn for a white page",
      "Views/Design/DesignImportDialog.swift": "progress sheen highlight",
      "Views/Editor/EditorPreviewViews.swift": "image transparency checkerboard"
    };
    const STOCK_CHROME =
      /\.borderedProminent\b|\.buttonStyle\(\.bordered\)|\.pickerStyle\(\.segmented\)|\.listStyle\(\.inset/;
    // The one switch / checkbox / spinner live in App/MokunToggleStyles.swift; a determinate bar
    // (`ProgressView(value:`) is not a spinner.
    const STOCK_SWITCH = /\.toggleStyle\(\.(?:switch|checkbox)\)/;
    const RAW_SPINNER = /ProgressView\((?!value:)/;
    const RADIUS = /RoundedRectangle\(cornerRadius: [^)]*\)/g;
    const RETIRED_TWIN = /\b(InspectorEmptyState|ArtifactHeaderButton|SettingsSegmentedControl)\b/;
    const hits: string[] = [];
    for (const dir of ["Views", "App", "ViewModels", "Models"]) {
      for (const abs of walkSwift(path.join(MAC_APP_ROOT, dir))) {
        const rel = path.relative(MAC_APP_ROOT, abs);
        if (rel === "App/MokunFonts.swift" || rel === "App/MokunTheme.swift") continue;
        const art = rel in COLOR_ART;
        text: for (const [index, line] of readFileSync(abs, "utf8").split("\n").entries()) {
          const at = `${rel}:${index + 1}`;
          if (line.trimStart().startsWith("//")) continue text;
          if (!art && SEMANTIC_SYSTEM_COLOR.test(line)) hits.push(`${at} system color`);
          if (STOCK_CHROME.test(line)) hits.push(`${at} stock control style`);
          if (STOCK_SWITCH.test(line))
            hits.push(`${at} stock switch or checkbox (use MokunToggleStyle / MokunCheckboxStyle)`);
          if (rel !== "App/MokunToggleStyles.swift" && RAW_SPINNER.test(line))
            hits.push(`${at} raw ProgressView (use MokunSpinner)`);
          if (RETIRED_TWIN.test(line)) hits.push(`${at} retired control`);
          for (const match of line.matchAll(RADIUS)) {
            if (!match[0].includes(".continuous")) hits.push(`${at} non-continuous radius`);
          }
        }
      }
    }
    for (const rel of Object.keys(COLOR_ART)) {
      if (!existsSync(path.join(MAC_APP_ROOT, rel))) hits.push(`${rel} stale color exception`);
    }
    expect(hits).toEqual([]);
  });

  it("draws every Mac rule through MokunDivider, with a shrinking baseline", () => {
    // `App/MokunHeaders.swift` owns the line (`MokunDivider(strength:)`, or a `MokunPaneHeader`
    // divider). A raw `Divider()` or a `.frame(height: 1)` fill elsewhere is debt that only
    // shrinks: a new, grown or stale row fails. Twin: tokens.test.ts in apps/tauri-gui.
    const BASELINE: Record<string, number> = {
      "App/MokunMenuCommands.swift": 3,
      "Views/Agents/AgentEditorModeViews.swift": 2,
      "Views/Agents/AgentEditorParts.swift": 1,
      "Views/Agents/AgentMenuBarView.swift": 1,
      "Views/Agents/AgentsPageRows.swift": 1,
      "Views/Chat/AssistantMessageRow.swift": 2,
      "Views/Chat/BrowserPane+Header.swift": 3,
      "Views/Chat/ChatCanvasChrome.swift": 1,
      "Views/Chat/CanvasTableGrid.swift": 1,
      "Views/Chat/ChatCanvasRendererViews.swift": 4,
      "Views/Chat/ChatComposerSurfacePickers.swift": 1,
      "Views/Chat/ChatOutlineRowViews.swift": 1,
      "Views/Chat/CompactionDividerRow.swift": 1,
      "Views/Chat/ComposerModelThinkingPicker.swift": 1,
      "Views/Chat/EmailDraftCardView.swift": 1,
      "Views/Chat/FileAutocomplete.swift": 1,
      "Views/Chat/MarkdownRenderer.swift": 2,
      "Views/Chat/MarkdownRichBlocks.swift": 1,
      "Views/Chat/MarkdownTableBlock.swift": 1,
      "Views/Chat/MermaidViewer.swift": 1,
      "Views/Chat/MessageRows.swift": 2,
      "Views/Chat/PlacesMapCard.swift": 2,
      "Views/Chat/SubAgentDetailBody.swift": 1,
      "Views/Chat/TurnFilesChangedCard.swift": 2,
      "Views/ChatViewTimeline.swift": 1,
      "Views/ContentViewSidebar.swift": 1,
      "Views/Design/DesignBoardView.swift": 1,
      "Views/Design/DesignFolderRow.swift": 1,
      "Views/Design/DesignOverviewComponents.swift": 1,
      "Views/Design/DesignPreviewMenus.swift": 4,
      "Views/Design/DesignProjectPage.swift": 1,
      "Views/Design/DesignShareMenu.swift": 2,
      "Views/Design/DesignSystemSwitchPanel.swift": 1,
      "Views/Editor/EditorChromeViews.swift": 1,
      "Views/Editor/WorkspaceEditorPanel.swift": 3,
      "Views/Inspector/ArtifactTile.swift": 1,
      "Views/Inspector/ExplorerActions+WorkingFolder.swift": 2,
      "Views/Inspector/ExplorerActions.swift": 3,
      "Views/Inspector/InspectorFilesPanel+WorkingFolder.swift": 1,
      "Views/Licenses/OpenSourceLicensesView.swift": 1,
      "Views/ChatDestination.swift": 1,
      "Views/SessionListRowMenu.swift": 1
    };
    const found: Record<string, number> = {};
    for (const dir of ["Views", "App"]) {
      for (const abs of walkSwift(path.join(MAC_APP_ROOT, dir))) {
        const rel = path.relative(MAC_APP_ROOT, abs);
        if (rel === "App/MokunHeaders.swift") continue;
        let count = 0;
        for (const line of readFileSync(abs, "utf8").split("\n")) {
          const code = line.replace(/\/\/.*$/, "");
          if (/(?<![A-Za-z])Divider\(\)/.test(code) || /\.frame\(height: 1\)/.test(code)) count++;
        }
        if (count > 0) found[rel] = count;
      }
    }
    expect(found).toEqual(BASELINE);
  });

  it("scrolls chip, tab and card rows through MokunHorizontalStrip", () => {
    // `App/MokunHorizontalStrip.swift` owns the sideways wheel and the edge fade. A raw
    // `ScrollView(.horizontal …)` stays only where the content is the thing being read
    // (code, diffs, previews) or the view draws its own fade. Shrink-only: a new, grown or
    // stale row fails.
    const RAW_SCROLLERS: Record<string, { count: number; reason: string }> = {
      "Views/Chat/MarkdownCodeBlock.swift": { count: 1, reason: "code lines" },
      "Views/Chat/MarkdownRichBlocks.swift": { count: 1, reason: "code lines" },
      "Views/Chat/MarkdownTableBlock.swift": {
        count: 1,
        reason: "table body, fades through scrollEdgeFade (wheel stays with the chat)"
      },
      "Views/Chat/MermaidBlock.swift": { count: 1, reason: "diagram with drag-pan and own fade" },
      "Views/Chat/CanvasTableGrid.swift": { count: 1, reason: "2D table" },
      "Views/Chat/ChatCanvasRendererViews.swift": { count: 1, reason: "2D image canvas" },
      "Views/Chat/ChatCanvasChrome.swift": { count: 1, reason: "2D canvas page" },
      "Views/Design/DesignPreviewPane.swift": { count: 1, reason: "2D design preview" },
      "Views/Inspector/ArtifactPreviewViews.swift": { count: 1, reason: "2D artifact preview" },
      "Views/Inspector/InspectorArtifactsPanel.swift": { count: 1, reason: "2D artifact preview" }
    };
    const SCROLL_VIEW = /\bScrollView\(\s*\[?\s*\.horizontal\b/g;
    const OWNER = "App/MokunHorizontalStrip.swift";
    const found: Record<string, number> = {};
    for (const dir of ["Views", "App"]) {
      for (const abs of walkSwift(path.join(MAC_APP_ROOT, dir))) {
        const rel = path.relative(MAC_APP_ROOT, abs);
        if (rel === OWNER) continue;
        const text = readFileSync(abs, "utf8").split("\n").map(codeOnly).join("\n");
        const count = [...text.matchAll(SCROLL_VIEW)].length;
        if (count > 0) found[rel] = count;
      }
    }
    expect(found).toEqual(
      Object.fromEntries(Object.entries(RAW_SCROLLERS).map(([rel, row]) => [rel, row.count]))
    );
  });

  it("scrolls Companion chip, tab and card rows through CompanionHorizontalStrip", () => {
    // `CompanionHorizontalStrip.swift` owns the edge fade (extent + mask live in MokunGUIKit).
    // A raw `ScrollView(.horizontal …)` stays only where the content is the thing being read.
    // Shrink-only: a new, grown or stale row fails.
    const RAW_SCROLLERS: Record<string, { count: number; reason: string }> = {
      "MarkdownView.swift": { count: 2, reason: "code lines and table body" },
      "MermaidBlock.swift": { count: 1, reason: "diagram" }
    };
    const companion = path.join(REPO_ROOT, "packages/ios-gui/MokunCompanion");
    const SCROLL_VIEW = /\bScrollView\(\s*\[?\s*\.horizontal\b/g;
    const found: Record<string, number> = {};
    for (const abs of walkSwift(companion)) {
      const rel = path.relative(companion, abs);
      if (rel === "CompanionHorizontalStrip.swift") continue;
      const text = readFileSync(abs, "utf8").split("\n").map(codeOnly).join("\n");
      const count = [...text.matchAll(SCROLL_VIEW)].length;
      if (count > 0) found[rel] = count;
    }
    expect(found).toEqual(
      Object.fromEntries(Object.entries(RAW_SCROLLERS).map(([rel, row]) => [rel, row.count]))
    );
  });

  it("paints the Mac window ground in one place", () => {
    // `shellWindowBackground()` (Views/ShellChrome.swift) paints the ground once behind the
    // window; pages and panes on it stay transparent, and a surface that must hide a view
    // mounted beneath it calls the same modifier. A direct `windowBackground` fill is left to
    // surfaces of their own — dialogs, sheets, a card's interior over a web view, content
    // blocks — pinned per file, so a new page-scale fill shows up here instead of becoming a
    // second ground beside the papers.
    const PAPER_SURFACES: Record<string, number> = {
      "Views/Chat/BrowserPageStatusViews.swift": 2,
      "Views/Chat/BrowserPane.swift": 1,
      "Views/Chat/ChangesReviewPanel.swift": 1,
      "Views/Chat/ChatCanvasPageView.swift": 1,
      "Views/Chat/ChatCanvasPane.swift": 1,
      "Views/Chat/MarkdownTableBlock.swift": 1,
      "Views/Chat/MarkdownWebPreview.swift": 1,
      "Views/Chat/WhiteboardCanvasBody.swift": 1,
      "Views/Design/DeckNotesPane.swift": 1,
      "Views/Design/DeckPresenterViews.swift": 1,
      "Views/Design/DeckSlideStrip.swift": 1,
      "Views/Design/DesignBoardView.swift": 1,
      "Views/Design/DesignPreviewPane.swift": 2,
      "Views/LocalModels/FindModelsSheet.swift": 1,
      "Views/Onboarding/OnboardingKeyDialog.swift": 1,
      "Views/Onboarding/OnboardingTerminalStep.swift": 1,
      "Views/ProjectFormControls.swift": 1,
      "Views/Settings/PersonalizationPreview.swift": 1,
      "Views/Settings/SettingsSheetScaffold.swift": 1,
      "Views/ShellImageLightbox.swift": 1
    };
    const OWNERS = new Set(["App/MokunTheme.swift", "Views/ShellChrome.swift"]);
    const found: Record<string, number> = {};
    for (const dir of ["Views", "App"]) {
      for (const abs of walkSwift(path.join(MAC_APP_ROOT, dir))) {
        const rel = path.relative(MAC_APP_ROOT, abs);
        if (OWNERS.has(rel)) continue;
        let count = 0;
        for (const line of readFileSync(abs, "utf8").split("\n")) {
          if (/\bMokunTheme\.windowBackground\b/.test(codeOnly(line))) count++;
        }
        if (count > 0) found[rel] = count;
      }
    }
    expect(found).toEqual(PAPER_SURFACES);
  });

  it("dims and blurs behind every Mac dialog through the one shell backdrop", () => {
    // `ShellBackdrop` (Views/ShellModal.swift) is the only view that draws `MokunTheme.scrim`
    // behind a dialog and the only caller of `.sheet(`: `mokunSheet` wraps it so the shell
    // dims while a native sheet (its own window, which dims nothing) is open. AppKit panels
    // (NSOpenPanel / NSSavePanel / NSAlert / `fileImporter`) are system UI and stay as they are.
    const OWNER = "Views/ShellModal.swift";
    const SCRIM = /\bMokunTheme\.scrim\b/;
    const SHEET = /(?:^|[\s.(])sheet\((?:isPresented|item):/;
    const hits: string[] = [];
    for (const dir of ["Views", "App", "ViewModels"]) {
      for (const abs of walkSwift(path.join(MAC_APP_ROOT, dir))) {
        const rel = path.relative(MAC_APP_ROOT, abs);
        if (rel === OWNER) continue;
        for (const [index, line] of readFileSync(abs, "utf8").split("\n").entries()) {
          if (line.trimStart().startsWith("//")) continue;
          if (SCRIM.test(line)) hits.push(`${rel}:${index + 1} scrim outside the backdrop`);
          if (SHEET.test(line)) hits.push(`${rel}:${index + 1} .sheet( instead of .mokunSheet(`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("keeps the shared UI action labels and avoided symbols out of Mac string literals", () => {
    // `contracts/ui-actions.json` names each action once; the Mac spells it only in
    // `App/MokunActions.swift`, every call site reads the action. Its icon-only
    // concepts list near-twin symbols (`avoid.symbol`) no Mac view may draw.
    const contract = JSON.parse(
      readFileSync(path.join(REPO_ROOT, "contracts/ui-actions.json"), "utf8")
    ) as {
      actions: { label: string; on?: { label: string } }[];
      glyphs: { avoid: { symbol: string[] } }[];
    };
    const labels = new Set(
      contract.actions.flatMap((a) => [a.label, ...(a.on ? [a.on.label] : [])])
    );
    const avoided = new Set(contract.glyphs.flatMap((g) => g.avoid.symbol));
    const hits: string[] = [];
    for (const abs of walkSwift(MAC_APP_ROOT)) {
      const rel = path.relative(MAC_APP_ROOT, abs);
      if (rel === "App/MokunActions.swift" || rel.startsWith("Resources")) continue;
      for (const [index, line] of readFileSync(abs, "utf8").split("\n").entries()) {
        for (const literal of line.replace(/\/\/.*$/, "").matchAll(/"((?:\\.|[^"\\])*)"/g)) {
          const text = literal[1] ?? "";
          if (labels.has(text) || avoided.has(text)) hits.push(`${rel}:${index + 1} "${text}"`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("keeps Mac spacing and text sizes on the shared scales", () => {
    // `MokunSpace.scale` / `MokunType.textScale` (App/MokunFonts.swift) are
    // the only literal paddings, stack spacings and text sizes a view may
    // use; off-scale values (3, 5, 7, 9, 18, 22 …) are what made the chrome
    // feel slightly uneven. Values above the last spacing step are page
    // layout and free. Tauri pins the same scales in tokens.test.ts.
    const fonts = readFileSync(
      path.join(REPO_ROOT, "packages/swift-gui/Mokun/App/MokunFonts.swift"),
      "utf8"
    );
    const scale = (name: string): Set<number> => {
      const body =
        new RegExp(`static let ${name}: \\[CGFloat\\] = \\[([^\\]]+)\\]`).exec(fonts)?.[1] ?? "";
      return new Set(body.split(",").map((v) => Number(v.trim())));
    };
    const space = scale("scale");
    const text = scale("textScale");
    // Tauri pins the same list against its text roles (tokens.test.ts).
    const spaceMax = Math.max(...space);
    const SPACE_PATTERNS = [
      /\.padding\((?:\.[a-zA-Z]+, |\[[^\]]*\], )?(\d+(?:\.\d+)?)\)/g,
      /(?<![A-Za-z])spacing: (\d+(?:\.\d+)?)(?=[,)\s])/g,
      /EdgeInsets\([^)]*?(?:top|leading|bottom|trailing): (\d+(?:\.\d+)?)/g
    ];
    const TEXT_PATTERN =
      /(?:MokunType\.chrome|MokunTheme\.chromeFont|MokunTheme\.proseFont|MokunType\.mono|chromeFont)\((\d+(?:\.\d+)?)(?=[,)])/g;
    // Edited by another session when this ratchet landed — retire on next touch.
    const DEBT = new Set(["Views/Chat/CitationViews.swift"]);
    const hits: string[] = [];
    const appRoot = path.join(REPO_ROOT, "packages/swift-gui/Mokun");
    for (const dir of ["Views", "App"]) {
      for (const abs of walkSwift(path.join(appRoot, dir))) {
        const rel = path.relative(appRoot, abs);
        if (DEBT.has(rel)) continue;
        for (const [index, line] of readFileSync(abs, "utf8").split("\n").entries()) {
          for (const pattern of SPACE_PATTERNS) {
            for (const match of line.matchAll(pattern)) {
              const value = Number(match[1]);
              if (!space.has(value) && value <= spaceMax)
                hits.push(`${rel}:${index + 1} space ${value}`);
            }
          }
          for (const match of line.matchAll(TEXT_PATTERN)) {
            hits.push(
              `${rel}:${index + 1} text ${match[1]} — use a MokunType size or MokunTextRole`
            );
          }
        }
      }
    }
    expect(space.size).toBeGreaterThan(10);
    expect(text.size).toBeGreaterThan(8);
    expect(hits).toEqual([]);
  });

  it("keeps Mac glyph and system font sizes on the shared scales", () => {
    // `.system(size: n)` and `MokunSymbolImage(… pointSize: n)` slipped past
    // the text ratchet above: 8 / 9 pt glyphs and 12.5 pt text made the
    // chrome read "kleinteilig". A literal size must be a step of
    // `MokunType.textScale` or a `MokunIconSize` role (App/MokunFonts.swift);
    // views should name the role. Tauri twin: tokens.test.ts glyph sizes.
    const fonts = readFileSync(
      path.join(REPO_ROOT, "packages/swift-gui/Mokun/App/MokunFonts.swift"),
      "utf8"
    );
    const iconBody = /enum MokunIconSize \{([\s\S]*?)\n\}/.exec(fonts)?.[1] ?? "";
    const iconSizes = [...iconBody.matchAll(/static let \w+: CGFloat = (\d+(?:\.\d+)?)/g)].map(
      (match) => Number(match[1])
    );
    const LITERAL_SIZE =
      /(?:\.system\(size: |MokunType\.glyph\(|pointSize: )(\d+(?:\.\d+)?)(?=[,)\s])/g;
    // The desk pet is a drawing: its glyphs scale with the sprite, not the chrome.
    const ART = new Set(["Views/Chat/CompanionPetView.swift"]);
    // Edited by another session when this ratchet landed — retire on next touch.
    const DEBT = new Set<string>();
    const hits: string[] = [];
    const appRoot = path.join(REPO_ROOT, "packages/swift-gui/Mokun");
    for (const dir of ["Views", "App"]) {
      for (const abs of walkSwift(path.join(appRoot, dir))) {
        const rel = path.relative(appRoot, abs);
        if (ART.has(rel) || DEBT.has(rel)) continue;
        for (const [index, line] of readFileSync(abs, "utf8").split("\n").entries()) {
          for (const match of line.matchAll(LITERAL_SIZE)) {
            hits.push(`${rel}:${index + 1} size ${match[1]} — use a MokunIconSize role`);
          }
        }
      }
    }
    expect(iconSizes.length).toBeGreaterThan(6);
    expect(hits).toEqual([]);
  });

  it("keeps Mac control heights on the MokunControlSize scale", () => {
    // Fields, tabs, chips and icon buttons sized by hand drifted to 22 / 26 /
    // 30 / 34 and read "kleinteilig" next to Claude / ChatGPT (G9 / G10).
    // A literal height between 19 and 35 must be a step of the scale.
    const fonts = readFileSync(
      path.join(REPO_ROOT, "packages/swift-gui/Mokun/App/MokunFonts.swift"),
      "utf8"
    );
    const body =
      /enum MokunControlSize \{[\s\S]*?static let scale: \[CGFloat\] = \[([^\]]+)\]/.exec(
        fonts
      )?.[1] ?? "";
    const scale = new Set(body.split(",").map((v) => Number(v.trim())));
    const HEIGHT =
      /\.frame\((?:width: [\d.]+, )?height: (\d+(?:\.\d+)?)\)|minHeight: (\d+(?:\.\d+)?)/g;
    const DEBT = new Set([
      "App/MokunApp.swift",
      "Views/Chat/CitationViews.swift",
      "Views/Chat/CompanionPetView.swift"
    ]);
    const hits: string[] = [];
    const appRoot = path.join(REPO_ROOT, "packages/swift-gui/Mokun");
    for (const dir of ["Views", "App"]) {
      for (const abs of walkSwift(path.join(appRoot, dir))) {
        const rel = path.relative(appRoot, abs);
        if (DEBT.has(rel)) continue;
        for (const [index, line] of readFileSync(abs, "utf8").split("\n").entries()) {
          for (const match of line.matchAll(HEIGHT)) {
            const value = Number(match[1] ?? match[2]);
            if (value > 19 && value < 35 && !scale.has(value))
              hits.push(`${rel}:${index + 1} height ${value}`);
          }
        }
      }
    }
    expect(scale.size).toBeGreaterThan(3);
    expect(hits).toEqual([]);
  });

  it("keeps Mac eyebrow letter-spacing in the label owner and chips in the chip owner", () => {
    // One eyebrow (`mokunSectionLabel`) and one chip (`MokunChip`); Tauri twins `Eyebrow` / `Chip`.
    // Uppercase and letter spacing live in the label owner; a new `*Chip` / `*Pill` struct is a
    // `MokunChip` call, not a second look. BASELINE rows are shrink-only.
    const LABEL_OWNER = "App/MokunControls.swift";
    const LABEL_BASELINE = new Set(["Views/Inspector/ArtifactTile.swift"]);
    const CHIP_OWNER = "App/MokunChip.swift";
    const CHIP_BASELINE = new Set(
      `AgentGrantChip AgentSkillChip AgentStatusPillView AgentTriggerChip AttachedDocumentChip
        BrowserZoomChip CitationChip CitationChipsView MokunTabPill
        ComposerApprovalChip ComposerAttachmentChip ComposerCommandChip ComposerDictationPill
        ComposerEditingChip ComposerFolderChip ComposerMcpChip ComposerModelThinkingChip
        ComposerSkillsChip DesignCaptionPill DesignChoiceChip DesignCollectChip
        DesignComposerChipLabel DesignModelChip DesignNewVersionChip DesignOverlayPill
        DesignSystemComposerChip DiffStatusChip EditorTabPill
        FollowUpChipBody FollowUpChipStyle FollowUpChips FollowUpChipsFlow InspectorPillButton
        McpCountChip MermaidToggleChip OnboardingStatusChip ReferenceChip
        TabPill`.split(/\s+/)
    );
    const LABEL_STYLE = /\.textCase\(\.uppercase\)|\.kerning\(|\.tracking\(/;
    const CHIP_STRUCT = /^\s*(?:private |fileprivate )?struct (\w*(?:Chip|Pill)\w*)\b/;
    const hits: string[] = [];
    const seen = new Set<string>();
    for (const abs of walkSwift(MAC_APP_ROOT)) {
      const rel = path.relative(MAC_APP_ROOT, abs);
      for (const [index, line] of readFileSync(abs, "utf8").split("\n").entries()) {
        const code = codeOnly(line);
        if (rel !== LABEL_OWNER && LABEL_STYLE.test(code)) {
          if (LABEL_BASELINE.has(rel)) seen.add(rel);
          else hits.push(`${rel}:${index + 1} uppercase or letter spacing outside the label owner`);
        }
        const name = CHIP_STRUCT.exec(code)?.[1];
        if (name && rel !== CHIP_OWNER) {
          if (CHIP_BASELINE.has(name)) seen.add(name);
          else hits.push(`${rel}:${index + 1} new chip struct ${name}`);
        }
      }
    }
    const stale = [...LABEL_BASELINE, ...CHIP_BASELINE].filter((row) => !seen.has(row));
    expect(hits).toEqual([]);
    expect(stale).toEqual([]);
  });

  it("sizes Mac text buttons only by a MokunButtonSize step", () => {
    // `MokunSecondaryButtonStyle(height: 26, horizontalPadding: 13)` let every call
    // site invent a size (26 and 30 are not even on the scale), so Save sat
    // taller than Fetch models. A style takes `size:` — the step carries height and padding.
    const FREE_NUMBER =
      /Mokun(?:Primary|Secondary|Danger)ButtonStyle\([^)]*\b(?:height|minHeight|horizontalPadding):/;
    const hits: string[] = [];
    const appRoot = path.join(REPO_ROOT, "packages/swift-gui/Mokun");
    for (const dir of ["Views", "App"]) {
      for (const abs of walkSwift(path.join(appRoot, dir))) {
        const rel = path.relative(appRoot, abs);
        for (const [index, line] of readFileSync(abs, "utf8").split("\n").entries()) {
          if (FREE_NUMBER.test(line)) hits.push(`${rel}:${index + 1}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("starts the host git only behind the shared inspect overrides", () => {
    // A sandboxed shell can write `.git/config`; a bare host `git status` then runs its
    // fsmonitor / hooks. `HostGit.inspectArguments` mirrors the runtime's host-git overrides.
    const hits: string[] = [];
    for (const abs of walkSwift(MAC_APP_ROOT)) {
      const text = readFileSync(abs, "utf8");
      if (!text.includes("/usr/bin/git") || /enum HostGit\b/.test(text)) continue;
      if (!text.includes("HostGit.inspectArguments(")) {
        hits.push(path.relative(MAC_APP_ROOT, abs));
      }
    }
    expect(hits).toEqual([]);
  });

  it("animates Mac views only through MokunMotion", () => {
    // MokunMotion (App/MokunFonts.swift) owns durations and switches every
    // animation off under Reduce Motion; 19 ad-hoc durations and 17 springs
    // had drifted apart. A per-frame scroll follow (`linear(duration: 1/60)`)
    // is a mechanism, not a motion style.
    const AD_HOC =
      /\.(?:easeInOut|easeOut|easeIn)\(duration:|\.spring\(|\.interactiveSpring\(|\.bouncy\b|\.snappy\b/;
    const hits: string[] = [];
    const appRoot = path.join(REPO_ROOT, "packages/swift-gui/Mokun");
    for (const dir of ["Views", "App"]) {
      for (const abs of walkSwift(path.join(appRoot, dir))) {
        const rel = path.relative(appRoot, abs);
        if (
          rel === "App/MokunFonts.swift" ||
          rel === "App/MokunTheme.swift" ||
          rel === "App/MokunApp.swift" ||
          rel === "Views/Chat/CitationViews.swift"
        )
          continue;
        for (const [index, line] of readFileSync(abs, "utf8").split("\n").entries()) {
          if (AD_HOC.test(line)) hits.push(`${rel}:${index + 1}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("draws every Mac notice through MokunNoticeCard", () => {
    // `MokunNoticeCard` (App/MokunNoticeCard.swift) is the one in-surface notice (tone, glyph, padding,
    // radius, type roles); a view named *Banner* / *Callout* is a second card. The toast has its own
    // floating spec. Shrink-only baseline, each with the reason it is not a notice.
    const ALLOWED: Record<string, string> = {
      MokunToastBanner: "the toast: floating card with its own spec (MokunMotion toast timings)",
      DesignHistoryBanner:
        "floating pill over the design preview (DesignOverlayPill), not in-surface"
    };
    const NAMED = /\bstruct (\w*(?:Banner|Callout)\w*)\s*(?:<[^>]*>)?\s*:\s*View\b/g;
    const seen: string[] = [];
    for (const abs of walkSwift(MAC_APP_ROOT)) {
      for (const match of readFileSync(abs, "utf8").matchAll(NAMED)) seen.push(match[1] ?? "");
    }
    expect(seen.filter((name) => !(name in ALLOWED)).sort()).toEqual([]);
    expect(Object.keys(ALLOWED).filter((name) => !seen.includes(name))).toEqual([]);
  });

  it("keeps muted ink at full strength (no partial fade below WCAG AA)", () => {
    // `inkMuted` is the lightest text tone that still reaches 4.5:1 on every
    // surface (pinned in apps/tauri-gui `tokens.test.ts`). Fading it to 0.7–0.99
    // made "a bit lighter" text that failed AA (thinking preview at 0.76 was
    // 2.4:1). The ramp ink → inkSecondary → inkMuted → railInk is the hierarchy
    // (`railInk` is the deliberately quieter tier for tool rails and thinking,
    // never for answer text); size and weight do the rest. Low fades (< 0.7)
    // remain for disabled/pending glyphs.
    const FADED_MUTED = /inkMuted\.opacity\(0\.[7-9]\d*\)/;
    // Edited by another session when this ratchet landed — retire on next touch.
    const DEBT = new Set(["swift-gui/Mokun/Views/Chat/CitationViews.swift"]);
    const hits: string[] = [];
    for (const root of SWIFT_CLIENT_SOURCE_ROOTS) {
      for (const abs of walkSwift(root)) {
        const rel = path.relative(path.join(REPO_ROOT, "packages"), abs);
        if (DEBT.has(rel)) continue;
        for (const [index, line] of readFileSync(abs, "utf8").split("\n").entries()) {
          if (FADED_MUTED.test(line)) hits.push(`${rel}:${index + 1}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
  it("keeps Companion text on Dynamic Type, touch targets at 44 pt, loops behind Reduce Motion", () => {
    // Fixed point sizes ignore the user's text size; every face goes through
    // CompanionTheme (UIFontMetrics, capped), which is the only file that may
    // name a system font size.
    const companion = path.join(REPO_ROOT, "packages/ios-gui/MokunCompanion");
    const FIXED_FONT = /\.system\(\s*size:|\.systemFont\(ofSize|\.custom\([^)]*fixedSize:/;
    const SMALL_TARGET = /\.hitTarget\(\s*([0-9]+(?:\.[0-9]+)?)\s*\)/;
    const hits: string[] = [];
    for (const abs of walkSwift(companion)) {
      const rel = path.relative(companion, abs);
      const source = readFileSync(abs, "utf8");
      const motion = /accessibilityReduceMotion/.test(source);
      for (const [index, line] of source.split("\n").entries()) {
        const where = `${rel}:${index + 1}`;
        if (rel !== "CompanionTheme.swift" && FIXED_FONT.test(line))
          hits.push(`${where} fixed font`);
        const target = SMALL_TARGET.exec(line);
        if (target && Number(target[1]) < 44) hits.push(`${where} touch target < 44`);
        if (!motion && !rel.startsWith("Mermaid") && /\.repeatForever\(/.test(line)) {
          hits.push(`${where} endless animation without Reduce Motion`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
  it("keeps Companion spacing, radii and icon sizes on the shared scales, pinned to the Mac", () => {
    // `CompanionSpace` / `CompanionRadius` / `CompanionIconSize` repeat the Mac values; a literal
    // `.padding(N)`, `spacing: N` or `cornerRadius: N` elsewhere in the Companion is a value
    // that skipped the scale. Alpha and elevation are generated (`palette:generate`).
    const companion = path.join(REPO_ROOT, "packages/ios-gui/MokunCompanion");
    const table = (source: string, name: string) =>
      new Map(
        [
          ...(new RegExp(`enum ${name} \\{([\\s\\S]*?)\\n\\}`).exec(source)?.[1] ?? "").matchAll(
            /static let (\w+): CGFloat = (\d+(?:\.\d+)?)/g
          )
        ].map((m) => [m[1], Number(m[2])])
      );
    const mac = readFileSync(
      path.join(REPO_ROOT, "packages/swift-gui/Mokun/App/MokunFonts.swift"),
      "utf8"
    );
    const ios = readFileSync(path.join(companion, "CompanionTokens.swift"), "utf8");
    const macScale = /enum MokunSpace \{[\s\S]*?scale: \[CGFloat\] = \[([^\]]+)\]/
      .exec(mac)?.[1]
      ?.split(",")
      .map(Number);
    const iosScale = [...table(ios, "CompanionSpace").values()];
    expect(iosScale).toEqual(macScale);
    for (const [mine, theirs] of [
      ["CompanionRadius", "MokunRadius"],
      ["CompanionIconSize", "MokunIconSize"]
    ] as const) {
      const owned = table(ios, mine);
      expect(owned.size).toBeGreaterThan(5);
      expect(Object.fromEntries(owned)).toEqual(Object.fromEntries(table(mac, theirs)));
    }
    const LITERAL = /\.padding\((?:\.\w+, )?\d|(?<!\w)spacing: \d|cornerRadius: \d/;
    const hits: string[] = [];
    for (const abs of walkSwift(companion)) {
      const rel = path.relative(companion, abs);
      if (rel.startsWith("CompanionTokens")) continue;
      for (const [index, line] of readFileSync(abs, "utf8").split("\n").entries()) {
        if (LITERAL.test(codeOnly(line))) hits.push(`${rel}:${index + 1}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("makes every Mac click target reachable by VoiceOver and the keyboard", () => {
    // A single-click `onTapGesture` is invisible to VoiceOver and Tab.
    // `mokunTapAction` (Button trait + default action + Return / Space focus
    // stop) and `mokunDismissScrim` (backdrop, hidden) are the only places
    // that may use it; double-click shortcuts stay free.
    const SINGLE_TAP = /\.onTapGesture\s*(?:\{|\(perform:|\(count:\s*1\b)/;
    const hits: string[] = [];
    for (const dir of ["Views", "App"]) {
      for (const abs of walkSwift(path.join(MAC_APP_ROOT, dir))) {
        const rel = path.relative(MAC_APP_ROOT, abs);
        if (rel === MAC_ACCESSIBILITY) continue;
        for (const [index, line] of readFileSync(abs, "utf8").split("\n").entries()) {
          if (!line.trimStart().startsWith("//") && SINGLE_TAP.test(line))
            hits.push(`${rel}:${index + 1}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("hands the keyboard to a new Mac field through mokunFocusOnAppear only", () => {
    // Focus set in `onAppear` misses a field that is not in the responder chain yet
    // and lands on the window's first button.
    const FOCUS_IN_APPEAR = /\.onAppear\s*\{[^{}]*(?<!let )\b\w*[fF]ocus(?:ed)?\s*=/;
    const hits = ["Views", "App"].flatMap((dir) =>
      [...walkSwift(path.join(MAC_APP_ROOT, dir))]
        .filter((abs) => FOCUS_IN_APPEAR.test(readFileSync(abs, "utf8")))
        .map((abs) => path.relative(MAC_APP_ROOT, abs))
    );
    expect(hits).toEqual([]);
  });

  it("keeps Mac controls honest for VoiceOver: no empty-action Button, shortcut carriers hidden", () => {
    // A Button whose action does nothing is announced as a control that does
    // nothing (a static chip is a label). A `Button("")` that only carries a
    // shortcut goes through `mokunShortcutCarrier()` (zero size, no hit
    // target, hidden from VoiceOver).
    const emptyAction = macStatements(/^\s*Button\b/)
      .filter(({ text }) =>
        /^\s*Button\s*(?:\((?:action:\s*)?\{\s*\}\)|\{\s*\}\s*label)/.test(codeOnly(text))
      )
      .map(({ at }) => `${at} empty-action button`);
    const loose: string[] = [];
    for (const dir of ["Views", "App"]) {
      for (const abs of walkSwift(path.join(MAC_APP_ROOT, dir))) {
        const source = readFileSync(abs, "utf8");
        if (/Button\(""\)/.test(source) && !source.includes("mokunShortcutCarrier()"))
          loose.push(`${path.relative(MAC_APP_ROOT, abs)} Button("") not hidden`);
      }
    }
    expect([...emptyAction, ...loose]).toEqual([]);
  });

  it("gives every Mac symbol a spoken label or hides it", () => {
    // A bare SF Symbol is read as its name ("doc on doc"). A decorative one is
    // `.accessibilityHidden(true)`, a status mark is `mokunStatus(_:)` or a
    // label, and an icon-only Button carries its own `accessibilityLabel`.
    // `MokunSymbolImage` hides itself.
    const SPOKEN = /accessibility(?:Hidden|Label)|mokunStatus/;
    const bare = macStatements(/^\s*Image\(systemName:/)
      .filter(({ text }) => !SPOKEN.test(text))
      .map(({ at }) => `${at} symbol`);
    const unlabelled = macStatements(/^\s*Button\b/)
      .filter(({ text }) => !/\b(?:Text|Label|Toggle)\b/.test(codeOnly(text)))
      .filter(({ text }) => /\b(?:Image|MokunSymbolImage)\(/.test(text) && !SPOKEN.test(text))
      .map(({ at }) => `${at} icon-only button`);
    expect([...bare, ...unlabelled]).toEqual([]);
  });

  it("routes Mac text sizes through MokunType so one text scale reaches them", () => {
    // `MokunType.chrome` / `mono` follow the app's text size (MokunTextScale);
    // `MokunType.glyph` is the one fixed-size font (symbols, art, text already
    // sized from the chat size). A raw `.system(size:)` skips both.
    const hits: string[] = [];
    for (const dir of ["Views", "App"]) {
      for (const abs of walkSwift(path.join(MAC_APP_ROOT, dir))) {
        const rel = path.relative(MAC_APP_ROOT, abs);
        if (rel === "App/MokunFonts.swift" || rel === "App/MokunTheme.swift") continue;
        for (const [index, line] of readFileSync(abs, "utf8").split("\n").entries()) {
          if (!line.trimStart().startsWith("//") && /\.system\(size:/.test(line))
            hits.push(`${rel}:${index + 1}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("keeps Mac token colors above WCAG contrast on the surfaces they sit on", () => {
    // Text tokens reach 4.5:1 (AA) on every surface, in light and dark;
    // `railInk` (tool rails, thinking) is the quiet tier and keeps 3.5:1;
    // `accent` is the logo's apricot-orange for glyphs and lines (3:1) and stays
    // orange — a darker accent text would turn brown, so accent is never body
    // text.
    const colors = macThemeColors();
    const token = (name: string): { light: Rgb; dark: Rgb } => {
      const found = colors.get(name);
      if (!found) throw new Error(`missing token ${name}`);
      return found;
    };
    const surfaces = [
      "windowBackground",
      "panelBackground",
      "panelMuted",
      "chromeFill",
      "chromeRaised",
      "sidebarBackground"
    ];
    const surface = (name: string, mode: "light" | "dark"): Rgb => token(name)[mode];
    const low: string[] = [];
    for (const mode of ["light", "dark"] as const) {
      for (const text of ["ink", "inkSecondary", "inkMuted", "success", "danger", "warning"]) {
        for (const name of surfaces) {
          const ratio = contrastRatio(token(text)[mode], surface(name, mode));
          if (ratio < 4.5) low.push(`${mode} ${text} on ${name} ${ratio.toFixed(2)}`);
        }
      }
      for (const name of surfaces) {
        const ratio = contrastRatio(token("railInk")[mode], surface(name, mode));
        if (ratio < 3.5) low.push(`${mode} railInk on ${name} ${ratio.toFixed(2)}`);
      }
      for (const name of [
        "windowBackground",
        "panelBackground",
        "panelMuted",
        "chromeFill",
        "chromeRaised"
      ]) {
        const ratio = contrastRatio(token("accent")[mode], surface(name, mode));
        if (ratio < 3) low.push(`${mode} accent on ${name} ${ratio.toFixed(2)}`);
      }
      for (const fill of ["accentFill", "accentFillTop", "accentFillBottom"]) {
        const ratio = contrastRatio(token("onAccent")[mode], token(fill)[mode]);
        if (ratio < 4.5) low.push(`${mode} onAccent on ${fill} ${ratio.toFixed(2)}`);
      }
    }
    expect(low).toEqual([]);
    for (const mode of ["light", "dark"] as const) {
      const [r, g, b] = token("accent")[mode];
      const hue = (((g - b) / (r - Math.min(g, b))) * 60 + 360) % 360;
      expect(hue).toBeGreaterThan(20);
      expect(hue).toBeLessThan(35);
    }
  });
});
