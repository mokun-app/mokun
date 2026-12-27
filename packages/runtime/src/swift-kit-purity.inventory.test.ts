/**
 * `packages/MokunGUIKit` is the shared native client core: wire types, pure
 * presentation helpers, and a named set of transport / state / file pieces.
 * Only the files below may touch the listed APIs. Shrink-only: a new file, a
 * new API in a listed file or a row that no longer applies fails.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { swiftCode, walkSwift } from "./swift-source-test-support.js";

const KIT_SOURCES = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../MokunGUIKit/Sources/MokunGUIKit"
);

const IO_STATE_APIS = {
  URLSession: /\bURLSession\b/,
  URLSessionConfiguration: /\bURLSessionConfiguration\b/,
  WKURLSchemeHandler: /\bWKURLSchemeHandler\b/,
  WKScriptMessageHandler: /\bWKScriptMessageHandler(?:WithReply)?\b/,
  FileManager: /\bFileManager\b/,
  UserDefaults: /\bUserDefaults\b|@AppStorage\b/,
  Observable: /@Observable\b|\bObservableObject\b/,
  "Task.sleep": /\bTask\s*\.\s*sleep\b/,
  NotificationCenter: /\bNotificationCenter\b/,
  "Bundle.main": /\bBundle\s*(?:\.\s*main\b|=\s*\.main\b)/
} satisfies Record<string, RegExp>;

type IoStateApi = keyof typeof IO_STATE_APIS;
type Allowlist = Record<string, { apis: readonly IoStateApi[]; reason: string }>;

const ALLOWED: Allowlist = {
  "ArtifactLinkTrust.swift": {
    apis: ["WKScriptMessageHandler"],
    reason: "receives the trusted-click reports of a model-authored page"
  },
  "DesignPreviewTransport.swift": {
    apis: ["URLSession", "URLSessionConfiguration", "WKURLSchemeHandler"],
    reason: "authenticated loading of design previews into a web view"
  },
  "EmailDraftModel.swift": {
    apis: ["Observable", "Task.sleep"],
    reason: "client edit state of the e-mail draft card, debounced"
  },
  "SharedFileHandover.swift": {
    apis: ["FileManager"],
    reason: "files handed from the share sheet and clipboard to the composer"
  },
  "SlideMorphText.swift": { apis: ["Task.sleep"], reason: "animation timing" },
  "SlideSwap.swift": { apis: ["Task.sleep"], reason: "animation timing" },
  "UiLanguageChoice.swift": {
    apis: ["UserDefaults", "Bundle.main"],
    reason: "the stored interface language choice"
  },
  "UiLocaleHeader.swift": {
    apis: ["URLSessionConfiguration", "Bundle.main"],
    reason: "the interface language header on runtime requests"
  }
};

function usedApis(source: string): IoStateApi[] {
  const code = swiftCode(source);
  return (Object.keys(IO_STATE_APIS) as IoStateApi[]).filter((api) =>
    IO_STATE_APIS[api].test(code)
  );
}

function purityViolations(sources: ReadonlyMap<string, string>, allowed: Allowlist): string[] {
  const hits: string[] = [];
  const used = new Map([...sources].map(([file, text]) => [file, usedApis(text)]));
  for (const [file, apis] of used) {
    for (const api of apis) {
      if (!allowed[file]?.apis.includes(api)) hits.push(`${file} uses ${api}, not allowed`);
    }
  }
  for (const [file, { apis }] of Object.entries(allowed)) {
    for (const api of apis) {
      if (!used.get(file)?.includes(api)) hits.push(`${file} stale allowance ${api}`);
    }
  }
  return hits;
}

describe("MokunGUIKit I/O and state inventory", () => {
  it("keeps I/O and state in the Kit to the named files", () => {
    const sources = new Map(
      walkSwift(KIT_SOURCES).map((abs) => [
        path.relative(KIT_SOURCES, abs),
        readFileSync(abs, "utf8")
      ])
    );
    expect(sources.size).toBeGreaterThan(50);
    expect(purityViolations(sources, ALLOWED)).toEqual([]);
  });

  const allowed: Allowlist = { "Net.swift": { apis: ["URLSession"], reason: "transport" } };
  const net = "let session = URLSession.shared";

  it("fails on an unlisted file and on an unlisted API in a listed file", () => {
    const sources = new Map([
      ["Net.swift", `${net}\nlet files = FileManager.default`],
      ["Pure.swift", net],
      ["Lang.swift", "func f(bundle: Bundle = .main) { Task .sleep }"]
    ]);
    expect(purityViolations(sources, allowed)).toEqual([
      "Net.swift uses FileManager, not allowed",
      "Pure.swift uses URLSession, not allowed",
      "Lang.swift uses Task.sleep, not allowed",
      "Lang.swift uses Bundle.main, not allowed"
    ]);
  });

  it("ignores names inside comments and string literals, not inside interpolation", () => {
    const quiet = [
      "// URLSession",
      "/* outer /* FileManager */ UserDefaults */",
      'let a = "URLSession \\" FileManager"',
      'let b = #"raw " UserDefaults \\(NotificationCenter)"#',
      'let c = """\n  "Bundle.main" // @Observable\n  """'
    ].join("\n");
    expect(usedApis(quiet)).toEqual([]);
    expect(usedApis('let d = "\\(FileManager.default.temporaryDirectory)/x"')).toEqual([
      "FileManager"
    ]);
    expect(usedApis('let e = "//"; let f = UserDefaults.standard')).toEqual(["UserDefaults"]);
  });

  it("fails on an allowance that no longer applies", () => {
    expect(purityViolations(new Map([["Net.swift", "let session = 1"]]), allowed)).toEqual([
      "Net.swift stale allowance URLSession"
    ]);
    expect(purityViolations(new Map(), allowed)).toEqual(["Net.swift stale allowance URLSession"]);
  });
});
