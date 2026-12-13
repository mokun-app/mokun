/**
 * Digest and NTLM sign-in against real Chromium and local servers: the
 * server checks the Digest response hash and the NTLM handshake on one
 * connection; the credential goes to its own origin only.
 */

import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import type { Browser, BrowserContext, Page } from "playwright";
import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";
import { BrowserPanePrompts } from "./browser-pane-prompts.js";

const USER = "mira";
const PASSWORD = "correct horse";
const NONCE = "0a1b2c3d4e5f";
const REALM = "Staff";

let browser: Browser | null = null;
const servers: Server[] = [];

afterEach(async () => {
  await browser?.close();
  browser = null;
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

const md5 = (text: string): string => createHash("md5").update(text).digest("hex");

function page200(res: ServerResponse, title: string): void {
  res.writeHead(200, { "content-type": "text/html" });
  res.end(`<title>${title}</title>`);
}

/** Verifies the Digest response hash (RFC 7616, MD5, qop=auth). */
function digestOk(req: IncomingMessage): boolean {
  const header = req.headers.authorization ?? "";
  if (!header.startsWith("Digest ")) return false;
  const field = (name: string): string =>
    new RegExp(`${name}="?([^",]*)"?`).exec(header)?.[1] ?? "";
  if (field("username") !== USER || field("nonce") !== NONCE) return false;
  const ha1 = md5(`${USER}:${REALM}:${PASSWORD}`);
  const ha2 = md5(`${req.method}:${field("uri")}`);
  const expected = md5(`${ha1}:${NONCE}:${field("nc")}:${field("cnonce")}:auth:${ha2}`);
  return field("response") === expected;
}

function digestServer(seen: string[]): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    if (req.headers.authorization) seen.push(req.headers.authorization);
    if (digestOk(req)) return page200(res, "digest in");
    res.writeHead(401, {
      "www-authenticate": `Digest realm="${REALM}", nonce="${NONCE}", qop="auth", algorithm=MD5`
    });
    res.end("no");
  };
}

/** NTLM Type 3 user name (UTF-16LE when the unicode flag is set, else bytes). */
function type3User(message: Buffer): string {
  const length = message.readUInt16LE(36);
  const offset = message.readUInt32LE(40);
  const unicode = (message.readUInt32LE(60) & 1) !== 0;
  return message.subarray(offset, offset + length).toString(unicode ? "utf16le" : "latin1");
}

function type2(): string {
  const message = Buffer.alloc(48);
  message.write("NTLMSSP\0", 0, "latin1");
  message.writeUInt32LE(2, 8);
  message.writeUInt32LE(0x00028201, 20); // unicode + NTLM + target info absent
  message.fill(7, 24, 32); // server challenge
  message.writeUInt16LE(0, 12);
  message.writeUInt32LE(48, 16);
  return message.toString("base64");
}

interface NtlmLog {
  /** Local port of the connection that carried each handshake message. */
  sockets: number[];
  users: string[];
}

function ntlmServer(log: NtlmLog): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("NTLM ") ? Buffer.from(header.slice(5), "base64") : null;
    const type = token && token.length > 12 ? token.readUInt32LE(8) : 0;
    if (type === 1) {
      log.sockets.push(req.socket.remotePort ?? 0);
      res.writeHead(401, { "www-authenticate": `NTLM ${type2()}`, connection: "keep-alive" });
      return void res.end();
    }
    if (type === 3 && token) {
      log.sockets.push(req.socket.remotePort ?? 0);
      const user = type3User(token);
      log.users.push(user);
      if (user === USER) return page200(res, "ntlm in");
    }
    res.writeHead(401, { "www-authenticate": "NTLM", connection: "keep-alive" });
    res.end("no");
  };
}

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("condition not reached");
}

async function launch(): Promise<{
  context: BrowserContext;
  page: Page;
  prompts: BrowserPanePrompts;
} | null> {
  const playwright = await loadPlaywrightModule();
  if (!playwright) return null;
  browser = await playwright.chromium.launch({ headless: true });
  const context = await browser.newContext();
  const prompts = new BrowserPanePrompts(() => undefined);
  const guard = new BrowserPaneNetworkGuard(
    async () => ["93.184.216.34"],
    () => undefined,
    () => prompts
  );
  await guard.install(context);
  const page = await context.newPage();
  guard.trustUrl("http://127.0.0.1/");
  return { context, page, prompts };
}

async function answer(
  prompts: BrowserPanePrompts,
  page: Page,
  username: string,
  password: string
): Promise<void> {
  await until(() => prompts.find(page, "auth") !== null);
  await prompts.answer(prompts.find(page, "auth")!.id, { accept: true, username, password });
}

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "HTTP Digest and NTLM sign-in (Chromium)",
  () => {
    it("signs in with Digest, asks again after a wrong password, keeps the credential at home", async () => {
      const seenHere: string[] = [];
      const seenElsewhere: string[] = [];
      const here = await listen(digestServer(seenHere));
      const elsewhere = await listen(digestServer(seenElsewhere));
      const pane = await launch();
      if (!pane) return;
      const { page, prompts } = pane;

      await page.goto(`${here}/area`).catch(() => undefined);
      await until(() => prompts.find(page, "auth") !== null);
      expect(prompts.find(page, "auth")).toMatchObject({ scheme: "digest", realm: REALM });
      await answer(prompts, page, USER, "wrong");
      await until(() => seenHere.some((line) => line.includes('username="mira"')));
      // The rejected credential is asked for again rather than retried forever.
      await until(() => prompts.find(page, "auth") !== null);
      const attempts = seenHere.length;
      await answer(prompts, page, USER, PASSWORD);
      await until(async () => (await page.title()) === "digest in");
      expect(seenHere.length).toBeGreaterThan(attempts);

      await page.goto(`${elsewhere}/area`).catch(() => undefined);
      await until(() => prompts.find(page, "auth") !== null);
      expect(seenElsewhere).toEqual([]);
      expect(JSON.stringify(prompts.find(page, "auth"))).not.toContain(PASSWORD);
    }, 30_000);

    it("completes the NTLM handshake on one connection and rejects a wrong password", async () => {
      const log: NtlmLog = { sockets: [], users: [] };
      const base = await listen(ntlmServer(log));
      const pane = await launch();
      if (!pane) return;
      const { page, prompts } = pane;

      await page.goto(`${base}/area`).catch(() => undefined);
      await until(() => prompts.find(page, "auth") !== null);
      expect(prompts.find(page, "auth")).toMatchObject({ scheme: "ntlm" });
      await answer(prompts, page, "intruder", "nope");
      await until(() => log.users.includes("intruder"));
      await until(() => prompts.find(page, "auth") !== null);
      await answer(prompts, page, USER, PASSWORD);
      await until(async () => (await page.title()) === "ntlm in");
      expect(log.users).toContain(USER);
      expect(new Set(log.sockets.slice(-2)).size).toBe(1);
      expect(log.sockets.length).toBeGreaterThanOrEqual(2);
    }, 30_000);
  }
);
