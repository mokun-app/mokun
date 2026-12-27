/**
 * Every translated UI string of every client, by locale and surface, and the
 * glossary checks of `contracts/l10n-glossary/<locale>.json` run over them.
 * Surfaces: `android` (Android Companion `strings*.xml`), `apple` (Mac, iOS
 * Companion, share extension, shared kit String Catalogs), `tauri` (catalog
 * sections), `extension` (the browser extension's `_locales`), `runtime`
 * (display catalog and the artifact/design chrome tables).
 * Run directly to list the violations:
 * `node scripts/release/l10n-catalog-strings.mjs [locale] [surface]`.
 */

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { parseSource } from "./source-ast.mjs";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const STRING_CATALOGS = [
  "packages/swift-gui/Mokun/Localizable.xcstrings",
  "packages/swift-gui/Mokun/InfoPlist.xcstrings",
  "packages/MokunGUIKit/Sources/MokunGUIKit/Localizable.xcstrings",
  "packages/ios-gui/MokunCompanion/Localizable.xcstrings",
  "packages/ios-gui/MokunCompanion/InfoPlist.xcstrings",
  "packages/ios-gui/MokunShare/Localizable.xcstrings"
];

const ANDROID_RES = "packages/android-gui/app/src/main/res";
/** Android names its resource folders with qualifiers: `values` is base English and `values-b+zh+Hans` is `zh-Hans`. */
export const ANDROID_LOCALE_DIRS = {
  en: "values",
  de: "values-de",
  es: "values-es",
  fr: "values-fr",
  ja: "values-ja",
  "zh-Hans": "values-b+zh+Hans"
};
const TAURI_SECTIONS = "apps/tauri-gui/src/i18n/catalogs/sections";
const EXTENSION_LOCALES = "apps/browser-extension/public/_locales";
/** Chrome names its locale folders with an underscore: `zh_CN` is the glossary's `zh-Hans`. */
export const EXTENSION_LOCALE_DIRS = { "zh-Hans": "zh_CN" };
const DISPLAY_CATALOG = "packages/runtime/src/display-catalog";

/** Runtime tables that hold several languages in one file. */
const MULTI_LOCALE_RUNTIME_FILES = [
  "packages/runtime/src/design/design-locale-strings.ts",
  "packages/runtime/src/design/design-output-type-copy.ts"
];

/** Names a locale goes by as a table key or constant in runtime and Tauri sources. */
export const LOCALE_ALIASES = {
  en: ["en", "EN"],
  de: ["de", "DE"],
  es: ["es", "ES"],
  fr: ["fr", "FR"],
  ja: ["ja", "JA"],
  "zh-Hans": ["zh-Hans", "zh", "zhHans", "ZH_HANS", "ZH"]
};

export function glossaryLocales(root = REPO_ROOT) {
  const contract = JSON.parse(readFileSync(path.join(root, "contracts/ui-locale.json"), "utf8"));
  return contract.locales.filter((locale) => locale !== contract.baseLocale);
}

/** The product concepts every glossary translates (`contracts/l10n-glossary/terms.json`). */
export function readConcepts(root = REPO_ROOT) {
  return JSON.parse(readFileSync(path.join(root, "contracts/l10n-glossary/terms.json"), "utf8"))
    .concepts;
}

/** Team words no client's English UI string may contain, each with the plain word to use. */
export function readNeverInUi(root = REPO_ROOT) {
  return JSON.parse(readFileSync(path.join(root, "contracts/l10n-glossary/terms.json"), "utf8"))
    .neverInUi;
}

export function readGlossary(locale, root = REPO_ROOT) {
  return JSON.parse(
    readFileSync(path.join(root, "contracts/l10n-glossary", `${locale}.json`), "utf8")
  );
}

function stringUnitValues(localization, out = []) {
  if (!localization || typeof localization !== "object") return out;
  if (typeof localization.stringUnit?.value === "string") out.push(localization.stringUnit.value);
  for (const cases of Object.values(localization.variations ?? {})) {
    for (const variant of Object.values(cases)) stringUnitValues(variant, out);
  }
  for (const substitution of Object.values(localization.substitutions ?? {})) {
    stringUnitValues(substitution, out);
  }
  return out;
}

function appleStrings(locale, root) {
  const out = [];
  for (const file of STRING_CATALOGS) {
    const catalog = JSON.parse(readFileSync(path.join(root, file), "utf8"));
    for (const [key, entry] of Object.entries(catalog.strings)) {
      if (entry.shouldTranslate === false) continue;
      for (const text of stringUnitValues(entry.localizations?.[locale])) {
        out.push({ surface: "apple", where: `${file} ${JSON.stringify(key)}`, text });
      }
    }
  }
  return out;
}

/** The English source texts of the String Catalogs: each key, plus any explicit `en` variant. */
function appleEnglishStrings(root) {
  const out = [];
  for (const file of STRING_CATALOGS) {
    const catalog = JSON.parse(readFileSync(path.join(root, file), "utf8"));
    for (const [key, entry] of Object.entries(catalog.strings)) {
      if (entry.shouldTranslate === false) continue;
      const where = `${file} ${JSON.stringify(key)}`;
      out.push({ surface: "apple", where, text: key });
      for (const text of stringUnitValues(entry.localizations?.en)) {
        out.push({ surface: "apple", where, text });
      }
    }
  }
  return out;
}

function propertyName(node) {
  const name = node.name;
  if (!name) return undefined;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  return undefined;
}

function flattenObject(object, prefix, out) {
  for (const property of object.properties) {
    if (!ts.isPropertyAssignment(property)) continue;
    const key = propertyName(property);
    const keyPath = prefix ? `${prefix}.${key}` : key;
    const value = property.initializer;
    if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) {
      out.push({ key: keyPath, text: value.text });
    } else if (ts.isObjectLiteralExpression(value)) {
      flattenObject(value, keyPath, out);
    }
  }
  return out;
}

/** `{ … } as const` and `{ … } satisfies T` are the object literal. */
function unwrapAssertion(node) {
  let current = node;
  while (current && (ts.isAsExpression(current) || ts.isSatisfiesExpression(current))) {
    current = current.expression;
  }
  return current;
}

function tauriStrings(locale, root) {
  const out = [];
  const dir = path.join(root, TAURI_SECTIONS);
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".ts"))) {
    const sf = parseSource(readFileSync(path.join(dir, file), "utf8"), file);
    const visit = (node) => {
      const owner =
        (ts.isPropertyAssignment(node) && propertyName(node) === locale) ||
        (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === locale);
      const table = owner ? unwrapAssertion(node.initializer) : undefined;
      if (table && ts.isObjectLiteralExpression(table)) {
        for (const entry of flattenObject(table, "", [])) {
          out.push({
            surface: "tauri",
            where: `${TAURI_SECTIONS}/${file} ${entry.key}`,
            text: entry.text
          });
        }
        return;
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return out;
}

function extensionStrings(locale, root) {
  const dir = EXTENSION_LOCALE_DIRS[locale] ?? locale;
  const file = `${EXTENSION_LOCALES}/${dir}/messages.json`;
  const catalog = JSON.parse(readFileSync(path.join(root, file), "utf8"));
  return Object.entries(catalog).map(([key, entry]) => ({
    surface: "extension",
    where: `${file} ${key}`,
    text: entry.message
  }));
}

/** An argument name such as `["reason"]` or `textArg(a, "detail")` is code, not display text. */
function isCodeLiteral(node) {
  if (!/^[A-Za-z_]\w*$/.test(node.text)) return false;
  const parent = node.parent;
  if (ts.isCallExpression(parent)) return true;
  return ts.isArrayLiteralExpression(parent) && ts.isCallExpression(parent.parent);
}

function literalTexts(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    if (ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent)) return [];
    if (ts.isLiteralTypeNode(node.parent) || isCodeLiteral(node)) return [];
    if (
      (ts.isPropertyAssignment(node.parent) || ts.isPropertySignature(node.parent)) &&
      node.parent.name === node
    ) {
      return [];
    }
    if (ts.isElementAccessExpression(node.parent) || ts.isCaseClause(node.parent)) return [];
    return [node.text];
  }
  if (ts.isTemplateExpression(node)) {
    return [node.head.text + node.templateSpans.map((span) => `{}${span.literal.text}`).join("")];
  }
  return [];
}

function runtimeFileStrings(file, root, inLocale) {
  const sf = parseSource(readFileSync(path.join(root, file), "utf8"), file);
  const out = [];
  const visit = (node, active) => {
    const now = active || inLocale(node);
    if (now) {
      for (const text of literalTexts(node)) {
        for (const part of text.split("|"))
          out.push({ surface: "runtime", where: file, text: part });
      }
      if (ts.isTemplateExpression(node)) {
        for (const span of node.templateSpans) visit(span.expression, now);
        return;
      }
    }
    ts.forEachChild(node, (child) => visit(child, now));
  };
  visit(sf, false);
  return out;
}

function runtimeStrings(locale, root) {
  const aliases = LOCALE_ALIASES[locale] ?? [locale];
  const suffix = `-${locale.toLowerCase()}.ts`;
  const dir = path.join(root, DISPLAY_CATALOG);
  const out = [];
  const files = readdirSync(dir).filter(
    (name) => name.endsWith(".ts") && !name.endsWith(".test.ts")
  );
  for (const name of files.filter((n) => n.endsWith(suffix))) {
    out.push(...runtimeFileStrings(`${DISPLAY_CATALOG}/${name}`, root, () => true));
  }
  const ownsLocale = (node) =>
    (ts.isPropertyAssignment(node) && aliases.includes(propertyName(node))) ||
    (ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      aliases.includes(node.name.text));
  const perLocale = new RegExp(`-(en|${glossaryLocales(root).join("|")})\\.ts$`, "i");
  const shared = files
    .filter((name) => !perLocale.test(name))
    .map((name) => `${DISPLAY_CATALOG}/${name}`);
  for (const file of [...shared, ...MULTI_LOCALE_RUNTIME_FILES]) {
    out.push(...runtimeFileStrings(file, root, ownsLocale));
  }
  return out;
}

function decodeAndroidXml(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\\n/g, "\n")
    .replace(/\\t/g, "\t")
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
}

function androidStrings(locale, root) {
  const dirName = ANDROID_LOCALE_DIRS[locale] ?? `values-${locale}`;
  const dir = path.join(root, ANDROID_RES, dirName);
  const out = [];
  for (const file of readdirSync(dir)
    .filter((name) => name.startsWith("strings") && name.endsWith(".xml"))
    .sort()) {
    const xml = readFileSync(path.join(dir, file), "utf8");
    const rel = `${ANDROID_RES}/${dirName}/${file}`;
    for (const [, name, attrs, body] of xml.matchAll(
      /<string\s+name="([^"]+)"([^>]*)>([\s\S]*?)<\/string>/g
    )) {
      if (attrs.includes('translatable="false"')) continue;
      out.push({ surface: "android", where: `${rel} ${name}`, text: decodeAndroidXml(body) });
    }
    for (const [, name, attrs, body] of xml.matchAll(
      /<plurals\s+name="([^"]+)"([^>]*)>([\s\S]*?)<\/plurals>/g
    )) {
      if (attrs.includes('translatable="false"')) continue;
      for (const [, quantity, itemBody] of body.matchAll(
        /<item\s+quantity="([^"]+)">([\s\S]*?)<\/item>/g
      )) {
        out.push({
          surface: "android",
          where: `${rel} ${name}[${quantity}]`,
          text: decodeAndroidXml(itemBody)
        });
      }
    }
    for (const [, name, attrs, body] of xml.matchAll(
      /<string-array\s+name="([^"]+)"([^>]*)>([\s\S]*?)<\/string-array>/g
    )) {
      if (attrs.includes('translatable="false"')) continue;
      let idx = 0;
      for (const [, itemBody] of body.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
        out.push({
          surface: "android",
          where: `${rel} ${name}[${idx}]`,
          text: decodeAndroidXml(itemBody)
        });
        idx += 1;
      }
    }
  }
  return out;
}

export function catalogStrings(locale, root = REPO_ROOT) {
  if (locale === "en") {
    return [
      ...androidStrings(locale, root),
      ...appleEnglishStrings(root),
      ...tauriStrings(locale, root),
      ...extensionStrings(locale, root),
      ...runtimeStrings(locale, root)
    ];
  }
  return [
    ...androidStrings(locale, root),
    ...appleStrings(locale, root),
    ...tauriStrings(locale, root),
    ...extensionStrings(locale, root),
    ...runtimeStrings(locale, root)
  ];
}

/** The entries whose text contains one of the never-in-UI `words` (word-bounded, case-insensitive). */
export function neverInUiHits(entries, words) {
  const compiled = words.map((entry) => ({
    ...entry,
    regex: new RegExp(`(?<![\\p{L}\\p{N}])(?:${entry.word})(?![\\p{L}\\p{N}])`, "iu")
  }));
  return entries.flatMap((entry) =>
    compiled
      .filter((word) => word.regex.test(entry.text))
      .map((word) => ({ word: word.word, fix: word.use, ...entry }))
  );
}

/** The English strings of every client that contain a never-in-UI word (`terms.json` `neverInUi`). */
export function neverInUiViolations(root = REPO_ROOT) {
  return neverInUiHits(catalogStrings("en", root), readNeverInUi(root));
}

/** Every string of `locale` that one of its glossary checks rejects. */
export function glossaryViolations(locale, root = REPO_ROOT) {
  const checks = readGlossary(locale, root).checks.map((check) => ({
    ...check,
    regex: new RegExp(check.pattern, check.flags ?? ""),
    exceptRegex: check.except ? new RegExp(check.except, check.flags ?? "") : null
  }));
  const violations = [];
  for (const entry of catalogStrings(locale, root)) {
    for (const check of checks) {
      if (check.surfaces && !check.surfaces.includes(entry.surface)) continue;
      if (!check.regex.test(entry.text)) continue;
      if (check.exceptRegex?.test(entry.text)) continue;
      violations.push({ check: check.id, fix: check.fix, ...entry });
    }
  }
  return violations;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [onlyLocale, onlySurface] = process.argv.slice(2);
  for (const locale of glossaryLocales()) {
    if (onlyLocale && onlyLocale !== locale) continue;
    const found = glossaryViolations(locale).filter(
      (v) => !onlySurface || v.surface === onlySurface
    );
    for (const v of found)
      console.log(`${locale}\t${v.surface}\t${v.check}\t${v.where}\t${JSON.stringify(v.text)}`);
  }
}
