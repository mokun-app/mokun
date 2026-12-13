import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  allNodes,
  importSpecifiers,
  parseSource
} from "../../../../scripts/release/source-ast.mjs";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/** HTTP servers that deliberately sit outside the shared loopback request guard. */
const REVIEWED_EXCEPTIONS: Record<string, string> = {
  "ipc/ipc-server.ts":
    "token-authenticated API for native clients and companions; browsers are screened by the WebSocket Origin check",
  "mcp/oauth-callback-server.ts":
    "the OAuth redirect is a top-level cross-site navigation by design; it serves one path and takes only the authorization code",
  "provider/chatgpt-plan/chatgpt-plan-callback-server.ts":
    "the OAuth redirect is a top-level cross-site navigation by design; it serves one path, checks its own Host header and takes only the code of the attempt's own state",
  "tools/browser-pane/chrome-extension/extension-relay.ts":
    "WebSocket upgrades only, on secret paths, and every plain request is a 404; it checks its own Host header, takes the extension socket only from a trusted chrome-extension:// Origin and the CDP socket only without an Origin, so no web page reaches either (an extension page's handshake would fail the shared guard's Sec-Fetch-Site rule)",
  "tools/shell-sandbox/registry-proxy.ts":
    "a forward proxy for sandboxed package managers, never a browser origin; it answers only allow-listed registry hosts"
};

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (full.endsWith(".ts") && !/\.(test|inventory\.test)\.ts$/.test(full)) out.push(full);
  }
  return out;
}

const HTTP_MODULES = new Set(["node:http", "node:https", "http", "https"]);

function serverFiles(): { rel: string; text: string }[] {
  const found: { rel: string; text: string }[] = [];
  for (const file of sourceFiles(SRC)) {
    const text = readFileSync(file, "utf8");
    if (!text.includes("createServer")) continue;
    const sf = parseSource(text, file);
    if (
      !importSpecifiers(sf).some((spec: { specifier: string }) => HTTP_MODULES.has(spec.specifier))
    )
      continue;
    const creates = allNodes(sf).some(
      (node: { kind: number; expression?: { getText(): string } }) =>
        node.expression !== undefined &&
        /createServer$|createTlsServer$/.test(node.expression.getText())
    );
    if (creates) found.push({ rel: path.relative(SRC, file).split(path.sep).join("/"), text });
  }
  return found;
}

describe("loopback HTTP server guard", () => {
  it("routes every http(s) server through loopbackRequestRefusal or a reviewed exception", () => {
    const servers = serverFiles();
    expect(servers.length).toBeGreaterThan(0);
    const unguarded = servers
      .filter(
        ({ rel, text }) =>
          !text.includes("loopbackRequestRefusal(") && !(rel in REVIEWED_EXCEPTIONS)
      )
      .map(({ rel }) => rel);
    expect(unguarded).toEqual([]);
  });

  it("keeps no stale exception", () => {
    const present = new Set(serverFiles().map(({ rel }) => rel));
    const stale = Object.keys(REVIEWED_EXCEPTIONS).filter((rel) => !present.has(rel));
    expect(stale).toEqual([]);
  });
});
