import { execFileSync } from "node:child_process";
import { generateKeyPairSync, verify } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { readReleaseNotes } from "./release-notes.mjs";
import {
  buildAppcast,
  deltaName,
  deltasIn,
  privateKeyFromSparkle,
  xmlEscape
} from "./make-appcast.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "make-appcast.mjs");

function throwawayKey() {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return {
    seed: privateKey.export({ format: "jwk" }).d,
    publicKey
  };
}
const asSparkle = (seedB64Url) => Buffer.from(seedB64Url, "base64url").toString("base64");

describe("make-appcast", () => {
  it("signs the DMG bytes and writes the Sparkle fields", () => {
    const dir = makeTempDirSync();
    const dmg = path.join(dir, "Mokun.dmg");
    const bytes = Buffer.from("not really a disk image, but bytes all the same");
    writeFileSync(dmg, bytes);
    const { seed, publicKey } = throwawayKey();
    const out = path.join(dir, "appcast.xml");
    execFileSync(
      process.execPath,
      [
        SCRIPT,
        "--dmg",
        dmg,
        "--version",
        "1.0.2",
        "--build",
        "456",
        "--min-system",
        "26.0",
        "--download-url",
        "https://example.test/dl/Mokun.dmg",
        "--out",
        out
      ],
      { env: { ...process.env, SPARKLE_ED_PRIVATE_KEY: asSparkle(seed) } }
    );
    const xml = readFileSync(out, "utf8");
    expect(xml).toContain("<sparkle:version>456</sparkle:version>");
    expect(xml).toContain("<sparkle:shortVersionString>1.0.2</sparkle:shortVersionString>");
    expect(xml).toContain("<sparkle:minimumSystemVersion>26.0</sparkle:minimumSystemVersion>");
    expect(xml).not.toContain("releaseNotesLink");
    expect(xml).toContain(xmlEscape(readReleaseNotes("1.0.2")));
    expect(xml).toMatch(/<description sparkle:format="markdown">[^<]+<\/description>/);
    expect(xml).toContain(`url="https://example.test/dl/Mokun.dmg" length="${bytes.length}"`);
    const signature = /sparkle:edSignature="([^"]+)"/.exec(xml)?.[1];
    expect(signature).toBeTruthy();
    expect(verify(null, bytes, publicKey, Buffer.from(signature, "base64"))).toBe(true);
    expect(verify(null, Buffer.from("other"), publicKey, Buffer.from(signature, "base64"))).toBe(
      false
    );
  });

  it("accepts the 64-byte seed+public form and refuses a wrong length", () => {
    const { seed } = throwawayKey();
    const seedBytes = Buffer.from(seed, "base64url");
    expect(() =>
      privateKeyFromSparkle(Buffer.concat([seedBytes, seedBytes]).toString("base64"))
    ).not.toThrow();
    expect(() => privateKeyFromSparkle(Buffer.alloc(10).toString("base64"))).toThrow(/expected 32/);
  });

  it("rejects bad input and escapes XML", () => {
    const { seed } = throwawayKey();
    const base = {
      data: Buffer.from("x"),
      version: "1.0.0",
      build: "1",
      minSystem: "26.0",
      downloadUrl: "https://example.test/a.dmg",
      notes: "Fixed things.",
      privateKey: asSparkle(seed)
    };
    expect(() => buildAppcast({ ...base, build: "0" })).toThrow(/build/);
    expect(() => buildAppcast({ ...base, downloadUrl: "http://example.test/a.dmg" })).toThrow(
      /https/
    );
    expect(xmlEscape(`a&b<"c">`)).toBe("a&amp;b&lt;&quot;c&quot;&gt;");
    expect(() => buildAppcast({ ...base, notes: " \n" })).toThrow(/notes/);
    expect(buildAppcast({ ...base, downloadUrl: "https://example.test/a.dmg?x=1&y=2" })).toContain(
      "x=1&amp;y=2"
    );
  });

  it("lists the deltas to this version, each signed over its own bytes", () => {
    const dir = makeTempDirSync();
    const files = {
      [deltaName("1.8.0", "494")]: "from the older build",
      [deltaName("1.8.0", "650")]: "from the newer build",
      [deltaName("1.7.0", "494")]: "to another version",
      "Mokun-1.8.0.dmg": "the whole app"
    };
    for (const [name, bytes] of Object.entries(files)) writeFileSync(path.join(dir, name), bytes);
    const { seed, publicKey } = throwawayKey();
    const xml = buildAppcast({
      data: Buffer.from(files["Mokun-1.8.0.dmg"]),
      version: "1.8.0",
      build: "700",
      minSystem: "26.0",
      downloadUrl: "https://example.test/v1.8.0/Mokun-1.8.0.dmg",
      notes: "Fixed things.",
      privateKey: asSparkle(seed),
      deltas: deltasIn(dir, "1.8.0")
    });
    const [, list] = /<sparkle:deltas>([\s\S]*)<\/sparkle:deltas>/.exec(xml);
    const entries = [
      ...list.matchAll(/deltaFrom="(\d+)" url="([^"]+)" .*edSignature="([^"]+)"/g)
    ].map(([, from, url, signature]) => ({ from, url, signature }));
    expect(entries.map(({ from, url }) => [from, url])).toEqual([
      ["650", "https://example.test/v1.8.0/Mokun-1.8.0-from-650.delta"],
      ["494", "https://example.test/v1.8.0/Mokun-1.8.0-from-494.delta"]
    ]);
    for (const { url, signature } of entries) {
      const bytes = Buffer.from(files[path.basename(url)]);
      expect(verify(null, bytes, publicKey, Buffer.from(signature, "base64"))).toBe(true);
    }
  });

  it("leaves the delta list out of a release without deltas", () => {
    const xml = buildAppcast({
      data: Buffer.from("x"),
      version: "1.0.0",
      build: "1",
      minSystem: "26.0",
      downloadUrl: "https://example.test/a.dmg",
      notes: "Fixed things.",
      privateKey: asSparkle(throwawayKey().seed),
      deltas: deltasIn(makeTempDirSync(), "1.0.0")
    });
    expect(xml).not.toContain("sparkle:deltas");
  });

  it("embeds the notes as an escaped Markdown description that reads back unchanged", () => {
    const { seed } = throwawayKey();
    const notes =
      'Fixes **A & B** if x < y > z, "quoted" and `a]]>b`.\n\n- [link](https://example.test/?a=1&b=2)';
    const xml = buildAppcast({
      data: Buffer.from("x"),
      version: "1.0.0",
      build: "1",
      minSystem: "26.0",
      downloadUrl: "https://example.test/a.dmg",
      notes,
      privateKey: asSparkle(seed)
    });
    expect(xml).not.toContain("CDATA");
    expect(xml).not.toContain("releaseNotesLink");
    const body = /<description sparkle:format="markdown">([\s\S]*)<\/description>/.exec(xml)?.[1];
    const unescaped = body
      .replace(/&quot;/g, '"')
      .replace(/&gt;/g, ">")
      .replace(/&lt;/g, "<")
      .replace(/&amp;/g, "&");
    expect(unescaped).toBe(notes);
  });
});
