/**
 * Phase 4B/4C — test quality and flake quarantine inventory.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { isUtcDateActive } from "../../../scripts/release/quality-date.mjs";
import { calls, parseSource } from "../../../scripts/release/source-ast.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const FLAKE_REGISTER = path.join(REPO_ROOT, "scripts/release/flake-quarantine.json");

/** Measured Phase 4 baseline for private `(x as any)` test coupling. CQ-W-002. */
export const TEST_PRIVATE_ANY_BASELINE = 164;

/** Vendored upstream source keeps its own tests and style; these ratchets judge Mokun's. */
const VENDORED_PACKAGE = path.join(REPO_ROOT, "packages/codegraph");

function walkTests(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const abs = path.join(dir, name);
    if (abs === VENDORED_PACKAGE) continue;
    const st = statSync(abs);
    if (st.isDirectory()) {
      walkTests(abs, out);
      continue;
    }
    if (name.endsWith(".test.ts") || name.endsWith(".test.mjs")) out.push(abs);
  }
  return out;
}

/** `vi.stubGlobal(…)` / `vi.unstubAllGlobals()` calls by their member name on `vi`. */
function viCalls(sf: ts.SourceFile, member: string): number {
  return calls(sf, member).filter(
    ({ node }) =>
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "vi"
  ).length;
}

/** Unconditional `it.skip(…)` / `test.skip(…)` / `describe.skip(…)` calls (`skipIf` is the approved form). */
function unconditionalSkips(sf: ts.SourceFile): number {
  return calls(sf, "skip").filter(
    ({ node }) =>
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      ["it", "test", "describe"].includes(node.expression.expression.text)
  ).length;
}

describe("test quality inventory (Phase 4)", () => {
  it("counts stubGlobal and skip calls in code, not in comments or strings", () => {
    const sf = parseSource(
      [
        "// vi.stubGlobal('fetch', f); it.skip('x', () => {});",
        "const note = 'describe.skip(';",
        "vi.stubGlobal('fetch', f);",
        "afterEach(() => vi.unstubAllGlobals());",
        "it.skip('later', () => {});",
        "it.skipIf(ci)('conditional', () => {});"
      ].join("\n"),
      "probe.test.ts"
    );
    expect(viCalls(sf, "stubGlobal")).toBe(1);
    expect(viCalls(sf, "unstubAllGlobals")).toBe(1);
    expect(unconditionalSkips(sf)).toBe(1);
  });

  it("ratchets private (object as any) test coupling", () => {
    const files = [
      ...walkTests(path.join(REPO_ROOT, "packages")),
      ...walkTests(path.join(REPO_ROOT, "scripts/release"))
    ];
    let count = 0;
    for (const abs of files) {
      const text = readFileSync(abs, "utf8");
      count += [...text.matchAll(/\([^)]*\bas any\b[^)]*\)/g)].length;
    }
    expect(count).toBeLessThanOrEqual(TEST_PRIVATE_ANY_BASELINE);
  });

  it("requires stubGlobal fetch mocks to unstub in the same file", () => {
    const offenders: string[] = [];
    for (const abs of walkTests(path.join(REPO_ROOT, "packages"))) {
      const text = readFileSync(abs, "utf8");
      if (!text.includes("stubGlobal")) continue;
      const sf = parseSource(text, abs);
      if (viCalls(sf, "stubGlobal") > 0 && viCalls(sf, "unstubAllGlobals") === 0) {
        offenders.push(path.relative(REPO_ROOT, abs));
      }
    }
    // Pin the class: every stubGlobal test file must clean up.
    expect(offenders).toEqual([]);
  });

  it("requires every skipped test to have a dated quarantine row or skipIf guard", () => {
    const register = JSON.parse(readFileSync(FLAKE_REGISTER, "utf8")) as {
      quarantines: Array<{ id: string; testPattern: string; expiresAt: string }>;
    };
    const undated: string[] = [];
    for (const abs of walkTests(path.join(REPO_ROOT, "packages"))) {
      const text = readFileSync(abs, "utf8");
      const rel = path.relative(REPO_ROOT, abs);
      if (!text.includes("skip")) continue;
      if (unconditionalSkips(parseSource(text, abs)) === 0) continue;
      const covered = register.quarantines.some(
        (row) => rel.includes(row.testPattern) || text.includes(row.testPattern)
      );
      if (!covered) undated.push(rel);
    }
    expect(undated).toEqual([]);
  });

  it("pins flake quarantine rows with expiry and owner", () => {
    const register = JSON.parse(readFileSync(FLAKE_REGISTER, "utf8")) as {
      quarantines: Array<{
        id: string;
        owner: string;
        expiresAt: string;
        retirementGate: string;
      }>;
    };
    for (const row of register.quarantines) {
      expect(row.id.length).toBeGreaterThan(0);
      expect(row.owner.length).toBeGreaterThan(0);
      expect(
        isUtcDateActive(row.expiresAt),
        `${row.id}: quarantine expired or invalid (${row.expiresAt})`
      ).toBe(true);
      expect(row.retirementGate.length).toBeGreaterThan(0);
    }
  });
});

/**
 * Tracked files carry invented personal data only (AGENTS.md "Fixtures use
 * invented data, never real chats"). Fixtures once copied from real chats put
 * names, addresses and account data into git history; this pins the class.
 * A finding is fixed by fabricating the value, not by adding it here — the
 * lists below hold placeholders and public product addresses only.
 */
const PLACEHOLDER_EMAIL_HOSTS = ["example.com", "example.net", "example.org", "example.de"];
/** RFC 2606 / 6761 reserved top-level names. */
const RESERVED_TLDS = new Set(["example", "test", "invalid", "localhost"]);
/** Public, non-personal addresses: the product's imprint contact and the SSH remote user. */
const PUBLIC_EMAILS = new Set(["hello@mokun.app", "hello@mokun.app", "git@github.com"]);
/** File extensions that follow `@2x`-style asset names, not mail hosts. */
const ASSET_SUFFIXES = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "pdf"]);
/** Invented account names for home-folder paths (+ macOS's own `/Users/Shared`). */
const PLACEHOLDER_HOME_USERS = new Set([
  "a",
  "ada",
  "alice",
  "demo",
  "dev",
  "elsewhere",
  "me",
  "meta",
  "other",
  "preview",
  "private",
  "shared",
  "someone",
  "someone-else",
  "test",
  "u",
  "user",
  "x"
]);
/** Third-party metadata and licence texts (their authors' addresses), not authored content. */
const PERSONAL_DATA_SCAN_SKIP =
  /(?:^|\/)(?:package-lock\.json|bundle-package-lock\.json|THIRD_PARTY_NOTICES|sbom\.cdx\.json)$/;

const EMAIL = /[A-Za-z0-9._%+-]+@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})\b/g;
const HOME_FOLDER =
  /(?:^|[^A-Za-z0-9._/-])(?:\/Users\/|\/home\/|[A-Za-z]:(?:\\\\|\\)Users(?:\\\\|\\))([A-Za-z0-9][^/\\\s"'`<>:;,)\]}]*)/g;
const IBAN_CANDIDATE = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g;

function isPlaceholderEmail(address: string, host: string): boolean {
  const lowerHost = host.toLowerCase();
  const tld = lowerHost.slice(lowerHost.lastIndexOf(".") + 1);
  return (
    PUBLIC_EMAILS.has(address.toLowerCase()) ||
    RESERVED_TLDS.has(tld) ||
    ASSET_SUFFIXES.has(tld) ||
    PLACEHOLDER_EMAIL_HOSTS.some((h) => lowerHost === h || lowerHost.endsWith(`.${h}`))
  );
}

/** ISO 13616 mod-97 check: fixtures use check digits `00`, which never validate. */
function isValidIban(candidate: string): boolean {
  const compact = candidate.replace(/ /g, "");
  if (compact.length < 15 || compact.length > 34) return false;
  let remainder = 0;
  for (const ch of compact.slice(4) + compact.slice(0, 4)) {
    const digits = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

export function findPersonalData(text: string): string[] {
  const findings: string[] = [];
  for (const match of text.matchAll(EMAIL)) {
    const before = text[match.index - 1];
    // `user:pw@host` is URL userinfo; `\n@app` is an escape, not an address.
    if (before === ":" || before === "\\") continue;
    if (!isPlaceholderEmail(match[0], match[1]!)) findings.push(`e-mail ${match[0]}`);
  }
  for (const match of text.matchAll(HOME_FOLDER)) {
    if (!PLACEHOLDER_HOME_USERS.has(match[1]!.toLowerCase())) {
      findings.push(`home folder of "${match[1]}"`);
    }
  }
  for (const match of text.matchAll(IBAN_CANDIDATE)) {
    if (isValidIban(match[0])) findings.push(`IBAN ${match[0]}`);
  }
  return findings;
}

function trackedTextFiles(): string[] {
  return execFileSync("git", ["ls-files"], { cwd: REPO_ROOT, encoding: "utf8" })
    .split("\n")
    .filter((rel) => rel && !PERSONAL_DATA_SCAN_SKIP.test(rel))
    .filter((rel) => existsSync(path.join(REPO_ROOT, rel)));
}

describe("personal data inventory (fixtures use invented data)", () => {
  it("flags real-looking addresses, home folders and IBANs, not placeholders", () => {
    // Assembled at runtime so this file does not match its own scan.
    const at = "@";
    expect(findPersonalData(`mail jane.roe${at}mailhost.eu`)).toEqual([
      `e-mail jane.roe${at}mailhost.eu`
    ]);
    expect(findPersonalData(`cwd "${"/Us"}ers/janeroe/project"`)).toEqual([
      'home folder of "janeroe"'
    ]);
    expect(findPersonalData(`home: ${"C:"}\\Users\\janeroe\\AppData`)).toEqual([
      'home folder of "janeroe"'
    ]);
    expect(findPersonalData(`IBAN ${"DE89"} 3704 0044 0532 0130 00`)).toEqual([
      `IBAN ${"DE89"} 3704 0044 0532 0130 00`
    ]);
    expect(
      findPersonalData(
        [
          `jonas.wendt${at}kranich.example`,
          `t${at}example.com`,
          `https://user:pw${at}github.com/x`,
          `icon_16x16${at}2x.png`,
          `"${"/Us"}ers/dev/Projects"`,
          "docs/home/getting-started",
          `"${"/Us"}ers/…/x" "/home/.claude/settings.json"`,
          "DE00 0000 0000 0000 0000 00"
        ].join("\n")
      )
    ).toEqual([]);
  });

  it("keeps personal data out of every tracked text file", () => {
    const offenders: string[] = [];
    for (const rel of trackedTextFiles()) {
      const abs = path.join(REPO_ROOT, rel);
      if (statSync(abs).size > 4_000_000) continue;
      const bytes = readFileSync(abs);
      if (bytes.subarray(0, 8000).includes(0)) continue;
      for (const finding of findPersonalData(bytes.toString("utf8"))) {
        offenders.push(`${rel}: ${finding}`);
      }
    }
    expect(offenders, "replace each value with an invented one of the same shape").toEqual([]);
  });
});
