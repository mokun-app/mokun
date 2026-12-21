#!/usr/bin/env node
// Android icon table: `contracts/ui-actions.json` names the Phosphor glyph of every action and
// icon-only concept; the codepoints come from the Tauri client's table over the same bundled font,
// so the font and the mapping have one source. Run `npm run android-glyphs:generate` after editing
// either; `android-glyphs-generate.test.mjs` fails on stale output.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CONTRACT = "contracts/ui-actions.json";
const TAURI_TABLE = "apps/tauri-gui/src/ui/icons/PhosphorGlyph.tsx";
export const KOTLIN_OUT =
  "packages/android-gui/design/src/main/kotlin/app/mokun/design/icons/UiGlyphs.generated.kt";
const HEADER =
  "GENERATED from contracts/ui-actions.json by scripts/design/generate-android-glyphs.mjs — do not edit; run `npm run android-glyphs:generate`.";

/** Glyph id -> codepoint, read from the `UI_GLYPHS` table of the Tauri Phosphor renderer. */
export function loadCodepoints(source = readFileSync(path.join(REPO_ROOT, TAURI_TABLE), "utf8")) {
  const body = /const UI_GLYPHS[^{]*\{([\s\S]*?)\n\};/.exec(source)?.[1] ?? "";
  const table = new Map();
  for (const m of body.matchAll(/^\s*"?([\w-]+)"?:\s*0x([0-9a-f]+)/gim)) {
    table.set(m[1], Number.parseInt(m[2], 16));
  }
  return table;
}

const kotlinString = (text) => JSON.stringify(text).replaceAll("$", "\\$");
const codepoint = (n) => `0x${n.toString(16).toUpperCase()}`;

export function renderOutputs(
  contract = JSON.parse(readFileSync(path.join(REPO_ROOT, CONTRACT), "utf8")),
  codepoints = loadCodepoints()
) {
  const resolve = (glyph) => {
    const cp = codepoints.get(glyph);
    if (cp === undefined) throw new Error(`glyph "${glyph}" has no codepoint in ${TAURI_TABLE}`);
    return codepoint(cp);
  };
  const state = (s) => `GlyphState(${kotlinString(s.label)}, ${resolve(s.glyph)})`;
  const actions = contract.actions.map(
    (a) => `    ${kotlinString(a.id)} to UiActionSpec(${state(a)}, ${a.on ? state(a.on) : "null"}),`
  );
  const glyphs = contract.glyphs.map((g) => `    ${kotlinString(g.id)} to ${resolve(g.glyph)},`);
  const text = [
    `// ${HEADER}`,
    "",
    "package app.mokun.design.icons",
    "",
    "/** One state of an action: the English base label (accessible name) and the Phosphor codepoint. */",
    "public data class GlyphState(val label: String, val codePoint: Int)",
    "",
    "/** An action's resting state and, for a toggle, its pressed state. */",
    "public data class UiActionSpec(val rest: GlyphState, val on: GlyphState?)",
    "",
    "/** Every labelled action of `contracts/ui-actions.json`, by id. */",
    "public val UiActionTable: Map<String, UiActionSpec> = mapOf(",
    ...actions,
    ")",
    "",
    "/** The icon-only concepts (close, more, back), by id. */",
    "public val UiGlyphTable: Map<String, Int> = mapOf(",
    ...glyphs,
    ")",
    ""
  ].join("\n");
  return { outputs: new Map([[KOTLIN_OUT, text]]) };
}

export function writeOutputs() {
  const { outputs } = renderOutputs();
  for (const [rel, text] of outputs) {
    const file = path.join(REPO_ROOT, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return outputs.size;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(`android glyphs: wrote ${writeOutputs()} files`);
}
