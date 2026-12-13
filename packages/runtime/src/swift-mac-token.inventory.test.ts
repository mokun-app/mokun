/**
 * Ratchet: the Mac app names its radii, opacities and defaults keys.
 *
 * A corner radius is a `MokunRadius` role, a translucent layer a
 * `MokunOpacity` role, a stored setting a `MokunDefaultsKey`; `foregroundColor`
 * is the deprecated spelling of `foregroundStyle`, and a dictionary built with
 * `uniqueKeysWithValues` from data traps on the first duplicate key. This
 * counts each form per Mac file and fails when a file has more than its
 * baseline row or a new file has any; a lower count must be written back
 * (`UPDATE_SWIFT_MAC_TOKEN_BASELINE=1`). A heuristic by design: it only has to
 * stop growth, the tokens are the authority.
 */

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const BASELINE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "swift-mac-token.baseline.json"
);
const MAC_ROOT = "packages/swift-gui/Mokun";
const SKIPPED_DIRS = new Set(["Fixtures", "PreviewSupport", "Resources"]);
const DEFAULTS_KEY_OWNER = `${MAC_ROOT}/App/MokunDefaultsKey.swift`;

const FORMS = {
  /** `RoundedRectangle(cornerRadius: 10` / `.cornerRadius(10)` — name the radius. */
  radius: /\bcornerRadius:\s*\d|\.cornerRadius\(\s*\d/g,
  /** `.opacity(0.55)` — name the layer. */
  opacity: /\.opacity\(\s*\d[\d.]*\s*\)/g,
  /** Deprecated spelling of `foregroundStyle`. */
  foregroundColor: /\bforegroundColor\(/g,
  /** `Dictionary(uniqueKeysWithValues: rows)` traps on a duplicate key; a literal list is fine. */
  uniqueKeys: /\bDictionary\(\s*uniqueKeysWithValues:\s*(?![\s[])/g,
  /** A raw defaults key string outside `MokunDefaultsKey`. */
  defaultsKey:
    /@AppStorage\(\s*"|\b(?:set|string|bool|integer|double|object|data|array|stringArray|dictionary|removeObject)\([^)\n]*forKey:\s*"/g
} as const;

type Form = keyof typeof FORMS;
type Row = Partial<Record<Form, number>>;

function swiftFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) {
      if (!SKIPPED_DIRS.has(name)) swiftFiles(abs, out);
    } else if (name.endsWith(".swift")) {
      out.push(abs);
    }
  }
  return out;
}

function code(text: string): string {
  return text
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}

function countForms(source: string, skipDefaultsKey: boolean): Row {
  const row: Row = {};
  for (const form of Object.keys(FORMS) as Form[]) {
    if (form === "defaultsKey" && skipDefaultsKey) continue;
    const n = source.match(FORMS[form])?.length ?? 0;
    if (n > 0) row[form] = n;
  }
  return row;
}

function measure(): Record<string, Row> {
  const rows: Record<string, Row> = {};
  for (const file of swiftFiles(path.join(REPO_ROOT, MAC_ROOT)).sort()) {
    const rel = path.relative(REPO_ROOT, file).split(path.sep).join("/");
    const row = countForms(code(readFileSync(file, "utf8")), rel === DEFAULTS_KEY_OWNER);
    if (Object.keys(row).length > 0) rows[rel] = row;
  }
  return rows;
}

function readBaseline(): Record<string, Row> {
  return JSON.parse(readFileSync(BASELINE, "utf8")) as Record<string, Row>;
}

function deltas(
  measured: Record<string, Row>,
  baseline: Record<string, Row>,
  keep: (now: number, was: number) => boolean
): string[] {
  const out: string[] = [];
  for (const file of new Set([...Object.keys(measured), ...Object.keys(baseline)])) {
    for (const form of Object.keys(FORMS) as Form[]) {
      const now = measured[file]?.[form] ?? 0;
      const was = baseline[file]?.[form] ?? 0;
      if (keep(now, was)) out.push(`${file} ${form}: ${now} vs baseline ${was}`);
    }
  }
  return out;
}

describe("Swift Mac token ratchet", () => {
  it("adds no unnamed radius, opacity, defaults key, foregroundColor or uniqueKeysWithValues", () => {
    const measured = measure();
    if (process.env.UPDATE_SWIFT_MAC_TOKEN_BASELINE === "1") {
      writeFileSync(BASELINE, `${JSON.stringify(measured, null, 2)}\n`);
    }
    const grown = deltas(measured, readBaseline(), (now, was) => now > was);
    expect(grown, "use MokunRadius / MokunOpacity / MokunDefaultsKey / foregroundStyle").toEqual(
      []
    );
  });

  it("keeps the baseline tight", () => {
    const stale = deltas(measure(), readBaseline(), (now, was) => now < was);
    expect(stale, "lower the baseline (UPDATE_SWIFT_MAC_TOKEN_BASELINE=1)").toEqual([]);
  });

  it("recognizes the forms it counts", () => {
    const sample = [
      "RoundedRectangle(cornerRadius: 10, style: .continuous)",
      "RoundedRectangle(cornerRadius: MokunRadius.row)",
      "x.cornerRadius(6)",
      "Color.red.opacity(0.55)",
      "Color.red.opacity(MokunOpacity.dimmed)",
      ".foregroundColor(.red)",
      "Dictionary(uniqueKeysWithValues: rows.map { ($0.id, $0) })",
      "Dictionary(uniqueKeysWithValues: [(1, 2)])",
      '@AppStorage("showTokenCounts") var x = true',
      "@AppStorage(MokunDefaultsKey.showTokenCounts) var x = true",
      'UserDefaults.standard.set(1, forKey: "lastRun")',
      "UserDefaults.standard.set(1, forKey: MokunDefaultsKey.surfaceMode)",
      'env.removeValue(forKey: "MOKUN_ROOT")'
    ].join("\n");
    expect(countForms(sample, false)).toEqual({
      radius: 2,
      opacity: 1,
      foregroundColor: 1,
      uniqueKeys: 1,
      defaultsKey: 2
    });
  });
});
