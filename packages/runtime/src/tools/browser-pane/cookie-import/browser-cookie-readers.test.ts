import { createCipheriv, createHash } from "node:crypto";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { BrowserCookieSource } from "./browser-cookie-types.js";
import { BrowserCookieImportError } from "./browser-cookie-types.js";
import {
  decryptChromiumValue,
  deriveChromiumCbcKey,
  readChromiumCookieStore,
  resolveChromiumCookieKeys
} from "./chromium-cookie-reader.js";
import { readFirefoxCookieStore } from "./firefox-cookie-reader.js";
import { parseBinaryCookies } from "./safari-cookie-reader.js";

const NOW_MS = Date.UTC(2026, 9, 8);
const NOW_S = NOW_MS / 1000;
const DAY = 86_400;

function cbcEncrypt(plain: Buffer, key: Buffer, version = "v10"): Buffer {
  const cipher = createCipheriv("aes-128-cbc", key, Buffer.alloc(16, " "));
  return Buffer.concat([Buffer.from(version), cipher.update(plain), cipher.final()]);
}

function gcmEncrypt(plain: Buffer, key: Buffer): Buffer {
  const nonce = Buffer.alloc(12, 7);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([Buffer.from("v10"), nonce, body, cipher.getAuthTag()]);
}

function hostHash(host: string): Buffer {
  return createHash("sha256").update(host).digest();
}

function source(overrides: Partial<BrowserCookieSource>): BrowserCookieSource {
  return {
    id: "chrome:Default",
    browser: "chrome",
    browserName: "Google Chrome",
    profileName: "Person 1",
    engine: "chromium",
    cookiesPath: "",
    lastUsedMs: 0,
    ...overrides
  };
}

/** Chromium microseconds since 1601. */
function chromiumTime(unixSeconds: number): bigint {
  return BigInt(Math.round((unixSeconds + 11_644_473_600) * 1e6));
}

describe("Chromium values", () => {
  const key = deriveChromiumCbcKey("keychain-password", 1003);

  it("decrypts v10 and strips the host hash of store version ≥ 24", () => {
    const encrypted = cbcEncrypt(
      Buffer.concat([hostHash(".github.com"), Buffer.from("s3cret")]),
      key
    );
    expect(decryptChromiumValue(encrypted, { cbcV10: key }, true)).toBe("s3cret");
    const old = cbcEncrypt(Buffer.from("plain-old"), key);
    expect(decryptChromiumValue(old, { cbcV10: key }, false)).toBe("plain-old");
  });

  it("answers null for a wrong key, an unknown version and app-bound v20", () => {
    const encrypted = cbcEncrypt(Buffer.from("x".repeat(20)), key);
    expect(
      decryptChromiumValue(encrypted, { cbcV10: deriveChromiumCbcKey("other", 1003) }, false)
    ).toBeNull();
    expect(
      decryptChromiumValue(cbcEncrypt(Buffer.from("x"), key, "v20"), { cbcV10: key }, false)
    ).toBeNull();
    expect(
      decryptChromiumValue(cbcEncrypt(Buffer.from("x"), key, "v11"), { cbcV10: key }, false)
    ).toBeNull();
  });

  it("decrypts Windows AES-GCM values", () => {
    const gcmKey = Buffer.alloc(32, 3);
    expect(
      decryptChromiumValue(gcmEncrypt(Buffer.from("token"), gcmKey), { gcmV10: gcmKey }, false)
    ).toBe("token");
  });

  it("asks the macOS Keychain with a long timeout and maps a refusal", async () => {
    const calls: Array<{ args: string[]; timeout?: number }> = [];
    const keys = await resolveChromiumCookieKeys(
      source({ safeStorage: { keychainService: "Brave Safe Storage", linuxApplication: "brave" } }),
      {
        platform: "darwin",
        run: async (_command, args, _stdin, timeout) => {
          calls.push({ args, ...(timeout ? { timeout } : {}) });
          return { code: 0, stdout: "keychain-password\n", stderr: "" };
        }
      }
    );
    expect(keys.cbcV10?.equals(key)).toBe(true);
    expect(calls[0]?.args).toEqual(["find-generic-password", "-w", "-s", "Brave Safe Storage"]);
    expect(calls[0]?.timeout).toBeGreaterThan(30_000);

    await expect(
      resolveChromiumCookieKeys(source({}), {
        platform: "darwin",
        run: async () => ({ code: 128, stdout: "", stderr: "User canceled" })
      })
    ).rejects.toMatchObject({ code: "keychain_denied" });
  });

  it("uses the fixed v10 password and the Secret Service v11 password on Linux", async () => {
    const keys = await resolveChromiumCookieKeys(
      source({ safeStorage: { keychainService: "", linuxApplication: "chrome" } }),
      {
        platform: "linux",
        env: { DBUS_SESSION_BUS_ADDRESS: "unix:path=/x", PATH: "/usr/bin" },
        fileExists: (filePath) => filePath === path.join("/usr/bin", "secret-tool"),
        run: async (_command, args) => {
          expect(args).toEqual(["lookup", "application", "chrome"]);
          return { code: 0, stdout: "libsecret-pw\n", stderr: "" };
        }
      }
    );
    expect(keys.cbcV10?.equals(deriveChromiumCbcKey("peanuts", 1))).toBe(true);
    expect(keys.cbcV11?.equals(deriveChromiumCbcKey("libsecret-pw", 1))).toBe(true);
  });
});

describe("Chromium store", () => {
  it("reads live cookies with flags, expiry and SameSite; skips expired and partitioned ones", async () => {
    const dir = await makeTempDir("mokun-chromium-");
    const dbPath = path.join(dir, "Cookies");
    const key = deriveChromiumCbcKey("pw", 1003);
    const db = new DatabaseSync(dbPath);
    db.exec(`CREATE TABLE meta(key TEXT, value TEXT);
      INSERT INTO meta VALUES ('version', '24');
      CREATE TABLE cookies(host_key TEXT, name TEXT, value TEXT, encrypted_value BLOB, path TEXT,
        expires_utc INTEGER, is_secure INTEGER, is_httponly INTEGER, samesite INTEGER,
        is_persistent INTEGER, top_frame_site_key TEXT);`);
    const insert = db.prepare("INSERT INTO cookies VALUES (?,?,?,?,?,?,?,?,?,?,?)");
    const enc = (host: string, value: string) =>
      cbcEncrypt(Buffer.concat([hostHash(host), Buffer.from(value)]), key);
    insert.run(
      ".github.com",
      "user_session",
      "",
      enc(".github.com", "abc"),
      "/",
      chromiumTime(NOW_S + DAY),
      1,
      1,
      1,
      1,
      ""
    );
    insert.run(
      "app.example.com",
      "sid",
      "",
      enc("app.example.com", "xyz"),
      "/",
      0n,
      0,
      0,
      0,
      0,
      ""
    );
    insert.run(
      ".old.com",
      "gone",
      "",
      enc(".old.com", "v"),
      "/",
      chromiumTime(NOW_S - DAY),
      1,
      0,
      2,
      1,
      ""
    );
    insert.run(
      ".embed.com",
      "chips",
      "",
      enc(".embed.com", "v"),
      "/",
      chromiumTime(NOW_S + DAY),
      1,
      0,
      0,
      1,
      "https://top.com"
    );
    insert.run(
      ".top.com",
      "own-chips",
      "",
      enc(".top.com", "mine"),
      "/",
      chromiumTime(NOW_S + DAY),
      1,
      0,
      0,
      1,
      "https://top.com"
    );
    insert.run(
      ".locked.com",
      "bound",
      "",
      cbcEncrypt(Buffer.from("v"), key, "v20"),
      "/",
      chromiumTime(NOW_S + DAY),
      1,
      0,
      0,
      1,
      ""
    );
    db.close();

    const read = readChromiumCookieStore(source({ cookiesPath: dbPath }), { cbcV10: key }, NOW_MS);
    expect(read.unreadable).toBe(1);
    expect(read.cookies).toEqual([
      {
        name: "user_session",
        value: "abc",
        domain: ".github.com",
        path: "/",
        expires: Math.floor(NOW_S + DAY),
        httpOnly: true,
        secure: true,
        sameSite: "Lax"
      },
      // Session cookie; SameSite=None without Secure falls back to Lax.
      {
        name: "sid",
        value: "xyz",
        domain: "app.example.com",
        path: "/",
        expires: -1,
        httpOnly: false,
        secure: false,
        sameSite: "Lax"
      },
      // A partition of the cookie's own site stays a first-party sign-in, keeping its partition.
      {
        name: "own-chips",
        value: "mine",
        domain: ".top.com",
        path: "/",
        expires: Math.floor(NOW_S + DAY),
        httpOnly: false,
        secure: true,
        sameSite: "None",
        partitionKey: "https://top.com"
      }
    ]);
  });

  it("names a missing store as no_source", async () => {
    const dir = await makeTempDir("mokun-chromium-");
    expect(() =>
      readChromiumCookieStore(source({ cookiesPath: path.join(dir, "missing") }), {}, NOW_MS)
    ).toThrow(BrowserCookieImportError);
  });
});

describe("Firefox store", () => {
  it("reads the default container only and accepts millisecond expiry", async () => {
    const dir = await makeTempDir("mokun-firefox-");
    const dbPath = path.join(dir, "cookies.sqlite");
    const db = new DatabaseSync(dbPath);
    db.exec(`CREATE TABLE moz_cookies(originAttributes TEXT, name TEXT, value TEXT, host TEXT, path TEXT,
      expiry INTEGER, isSecure INTEGER, isHttpOnly INTEGER, sameSite INTEGER);`);
    const insert = db.prepare("INSERT INTO moz_cookies VALUES (?,?,?,?,?,?,?,?,?)");
    insert.run("", "a", "1", ".mozilla.org", "/", BigInt(NOW_S + DAY), 1, 0, 2);
    insert.run("", "b", "2", "news.example.co.uk", "/x", BigInt((NOW_S + DAY) * 1000), 1, 1, 0);
    insert.run("^userContextId=2", "c", "3", ".work.com", "/", BigInt(NOW_S + DAY), 1, 0, 1);
    db.close();

    const read = readFirefoxCookieStore(
      { ...source({ engine: "firefox", browserName: "Firefox" }), cookiesPath: dbPath },
      NOW_MS
    );
    expect(
      read.cookies.map((cookie) => [cookie.name, cookie.domain, cookie.sameSite, cookie.expires])
    ).toEqual([
      ["a", ".mozilla.org", "Strict", NOW_S + DAY],
      ["b", "news.example.co.uk", "None", NOW_S + DAY]
    ]);
  });
});

/** One binarycookies page with the given records. */
function binaryCookies(
  records: Array<{
    domain: string;
    name: string;
    path: string;
    value: string;
    flags: number;
    expiry: number;
  }>
): Buffer {
  const recordBuffers = records.map((record) => {
    const strings = [record.domain, record.name, record.path, record.value].map((s) =>
      Buffer.from(`${s}\0`)
    );
    const header = Buffer.alloc(56);
    let at = 56;
    const offsets = strings.map((s) => {
      const offset = at;
      at += s.length;
      return offset;
    });
    header.writeUInt32LE(at, 0);
    header.writeUInt32LE(record.flags, 8);
    header.writeUInt32LE(offsets[0]!, 16);
    header.writeUInt32LE(offsets[1]!, 20);
    header.writeUInt32LE(offsets[2]!, 24);
    header.writeUInt32LE(offsets[3]!, 28);
    header.writeDoubleLE(record.expiry - 978_307_200, 40);
    return Buffer.concat([header, ...strings]);
  });
  const pageHeader = Buffer.alloc(8 + records.length * 4 + 4);
  pageHeader.writeUInt32BE(0x100, 0);
  pageHeader.writeUInt32LE(records.length, 4);
  let offset = pageHeader.length;
  recordBuffers.forEach((record, index) => {
    pageHeader.writeUInt32LE(offset, 8 + index * 4);
    offset += record.length;
  });
  const page = Buffer.concat([pageHeader, ...recordBuffers]);
  const head = Buffer.alloc(12);
  head.write("cook", 0, "latin1");
  head.writeUInt32BE(1, 4);
  head.writeUInt32BE(page.length, 8);
  return Buffer.concat([head, page]);
}

describe("Safari store", () => {
  it("parses records with flags and Apple-epoch expiry", () => {
    const file = binaryCookies([
      {
        domain: ".apple.com",
        name: "dslang",
        path: "/",
        value: "DE-DE",
        flags: 0x5,
        expiry: NOW_S + DAY
      },
      { domain: "old.example", name: "x", path: "/", value: "y", flags: 0, expiry: NOW_S - DAY }
    ]);
    expect(parseBinaryCookies(file, NOW_MS)).toEqual([
      {
        name: "dslang",
        value: "DE-DE",
        domain: ".apple.com",
        path: "/",
        expires: NOW_S + DAY,
        httpOnly: true,
        secure: true,
        sameSite: "Lax"
      }
    ]);
    expect(parseBinaryCookies(Buffer.from("nope"), NOW_MS)).toBeNull();
  });
});
