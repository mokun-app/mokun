#!/usr/bin/env node
/**
 * Writes the Sparkle appcast for one Mac release: a single item whose enclosure
 * carries the DMG's length and its EdDSA signature. The private key (base64 of
 * the 32-byte Ed25519 seed, the text `generate_keys` exports) comes from
 * SPARKLE_ED_PRIVATE_KEY, never from an argument.
 *
 * The update dialog shows the Markdown of `docs/releases/<version>.md`, embedded
 * as the item's description. There is deliberately no releaseNotesLink: Sparkle
 * prefers a link over the description and would render the whole web page.
 *
 * Deltas beside the DMG (`mac-deltas.mjs`) are listed with it. Sparkle takes the one that
 * starts from the installed build and falls back to the DMG when none does or one fails.
 *
 *   node scripts/release/make-appcast.mjs --dmg Mokun.dmg --version 1.2.0 --build 345 \
 *     --min-system 26.0 --download-url https://…/Mokun.dmg --out appcast.xml
 */
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readReleaseNotes } from "./release-notes.mjs";

/** PKCS#8 prefix of an Ed25519 private key; the 32-byte seed follows. */
const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

/** @param {string} text */
export function xmlEscape(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** @param {string} base64 Sparkle's exported key: the 32-byte seed (a 64-byte seed+public form is accepted). */
export function privateKeyFromSparkle(base64) {
  const raw = Buffer.from(base64.trim(), "base64");
  if (raw.length !== 32 && raw.length !== 64) {
    throw new Error(`SPARKLE_ED_PRIVATE_KEY decodes to ${raw.length} bytes, expected 32`);
  }
  return createPrivateKey({
    key: Buffer.concat([PKCS8_ED25519_PREFIX, raw.subarray(0, 32)]),
    format: "der",
    type: "pkcs8"
  });
}

/** The release asset that turns the app of build `from` into `version`. */
export function deltaName(version, from) {
  if (!/^[1-9]\d*$/.test(from)) throw new Error(`"${from}" is not a build number`);
  return `Mokun-${version}-from-${from}.delta`;
}

/** The deltas to `version` in a folder, the newest starting build first. */
export function deltasIn(dir, version) {
  return readdirSync(dir)
    .flatMap((name) => {
      const from = /-from-(\d+)\.delta$/.exec(name)?.[1];
      return from && name === deltaName(version, from) ? [{ name, from }] : [];
    })
    .sort((a, b) => Number(b.from) - Number(a.from))
    .map(({ name, from }) => ({ name, from, data: readFileSync(path.join(dir, name)) }));
}

/** Where a file is and what proves it: the attributes every enclosure needs. */
function enclosure(url, data, key) {
  const signature = sign(null, data, key).toString("base64");
  return `url="${xmlEscape(url)}" length="${data.length}" type="application/octet-stream" sparkle:edSignature="${signature}"`;
}

function deltaList(deltas, downloadUrl, key) {
  if (deltas.length === 0) return "";
  const lines = deltas.map(({ name, from, data }) => {
    const url = new URL(name, downloadUrl).href;
    return `        <enclosure sparkle:deltaFrom="${from}" ${enclosure(url, data, key)}/>\n`;
  });
  return `      <sparkle:deltas>\n${lines.join("")}      </sparkle:deltas>\n`;
}

/**
 * @param {{ data: Buffer, version: string, build: string, minSystem: string, downloadUrl: string,
 *   notes: string, privateKey: string, date?: Date,
 *   deltas?: Array<{ name: string, from: string, data: Buffer }> }} input
 */
export function buildAppcast(input) {
  const { data, version, build, minSystem, downloadUrl, privateKey } = input;
  if (!/^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/.test(version))
    throw new Error(`bad --version "${version}"`);
  if (!/^[1-9]\d*$/.test(build)) throw new Error(`--build "${build}" is not a positive integer`);
  if (!/^\d+(\.\d+){1,2}$/.test(minSystem)) throw new Error(`bad --min-system "${minSystem}"`);
  if (!/^https:\/\//.test(downloadUrl)) throw new Error("--download-url must be https");
  if (typeof input.notes !== "string" || !input.notes.trim())
    throw new Error("the release notes are empty");
  const key = privateKeyFromSparkle(privateKey);
  const date = (input.date ?? new Date()).toUTCString();
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>Mokun</title>
    <item>
      <title>Mokun ${xmlEscape(version)}</title>
      <pubDate>${date}</pubDate>
      <sparkle:version>${build}</sparkle:version>
      <sparkle:shortVersionString>${xmlEscape(version)}</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>${minSystem}</sparkle:minimumSystemVersion>
      <description sparkle:format="markdown">${xmlEscape(input.notes.trim())}</description>
      <enclosure ${enclosure(downloadUrl, data, key)}/>
${deltaList(input.deltas ?? [], downloadUrl, key)}    </item>
  </channel>
</rss>
`;
}

function main() {
  const { values } = parseArgs({
    options: {
      dmg: { type: "string" },
      version: { type: "string" },
      build: { type: "string" },
      "min-system": { type: "string" },
      "download-url": { type: "string" },
      out: { type: "string" }
    }
  });
  for (const key of ["dmg", "version", "build", "min-system", "download-url", "out"]) {
    if (!values[key]) throw new Error(`missing --${key}`);
  }
  const privateKey = process.env.SPARKLE_ED_PRIVATE_KEY;
  if (!privateKey) throw new Error("SPARKLE_ED_PRIVATE_KEY is not set");
  if (!statSync(values.dmg).isFile()) throw new Error(`${values.dmg} is not a file`);
  const xml = buildAppcast({
    data: readFileSync(values.dmg),
    version: values.version,
    build: values.build,
    minSystem: values["min-system"],
    downloadUrl: values["download-url"],
    notes: readReleaseNotes(values.version),
    deltas: deltasIn(path.dirname(values.dmg), values.version),
    privateKey
  });
  writeFileSync(values.out, xml);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`make-appcast: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
