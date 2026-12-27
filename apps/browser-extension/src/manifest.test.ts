import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { EXTENSION_LOCALE_DIRS } from "../../../scripts/release/l10n-catalog-strings.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (file: string) => JSON.parse(readFileSync(path.join(root, file), "utf8"));
const manifest = readJson("public/manifest.json");
const contract = readJson("../../contracts/ui-locale.json") as {
  baseLocale: string;
  locales: string[];
};
const LOCALES = readdirSync(path.join(root, "public/_locales")).sort();

type Catalog = Record<string, { message: string; placeholders?: Record<string, unknown> }>;
const catalog = (locale: string): Catalog => readJson(`public/_locales/${locale}/messages.json`);

describe("manifest", () => {
  it("has the fixed development extension id", () => {
    const der = Buffer.from(manifest.key, "base64");
    const id = [...createHash("sha256").update(der).digest().subarray(0, 16)]
      .map((byte) => String.fromCharCode(97 + (byte >> 4)) + String.fromCharCode(97 + (byte & 15)))
      .join("");
    expect(id).toBe("lhmpdiblijjdmcmpeeomjcggaflihpap");
  });

  it("asks for the permissions that the code uses and no host access", () => {
    expect([...manifest.permissions].sort()).toEqual([
      "debugger",
      "favicon",
      "storage",
      "tabGroups",
      "tabs"
    ]);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.optional_host_permissions).toBeUndefined();
  });

  it("carries the version of the package", () => {
    expect(manifest.version).toBe(readJson("package.json").version);
  });

  it("points at icons and a service worker that the build produces", () => {
    for (const icon of Object.values(manifest.icons) as string[])
      expect(existsSync(path.join(root, "public", icon)), icon).toBe(true);
    expect(manifest.background.service_worker).toBe("lib/background.js");
    expect(existsSync(path.join(root, "src/background.ts"))).toBe(true);
  });
});

describe("locales", () => {
  it("are exactly the languages of the UI locale contract, under Chrome's folder names", () => {
    const folders = contract.locales.map((locale) => EXTENSION_LOCALE_DIRS[locale] ?? locale);
    expect(LOCALES).toEqual(folders.sort());
    expect(manifest.default_locale).toBe(contract.baseLocale);
  });

  it.each(LOCALES)("%s has the keys and placeholders of English", (locale) => {
    const base = catalog("en");
    const translated = catalog(locale);
    expect(Object.keys(translated).sort()).toEqual(Object.keys(base).sort());
    for (const [key, entry] of Object.entries(base)) {
      const other = translated[key]!;
      expect(Object.keys(other.placeholders ?? {}), key).toEqual(
        Object.keys(entry.placeholders ?? {})
      );
      for (const name of Object.keys(entry.placeholders ?? {}))
        expect(other.message, key).toContain(`$${name.toUpperCase()}$`);
    }
  });

  it.each(LOCALES)("%s holds the messages that the manifest names", (locale) => {
    const messages = catalog(locale);
    for (const field of [manifest.name, manifest.description, manifest.action.default_title]) {
      const key = /^__MSG_(\w+)__$/.exec(field)?.[1];
      expect(key && messages[key], `${field}`).toBeTruthy();
    }
    expect(messages["appDescription"]!.message.length).toBeLessThanOrEqual(132);
  });
});
