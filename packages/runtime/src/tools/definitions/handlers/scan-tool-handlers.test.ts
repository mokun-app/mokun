import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BrowserContext } from "playwright";
import { describe, expect, it } from "vitest";
import { handleWorkspaceScanTool, resolvePaneVerifyState } from "./scan-tool-handlers.js";
import { withEgressApproval } from "../../../permissions/egress-approval.js";
import { makeTempDir } from "@mokun/core/test-support";
import { BrowserPaneCookieJar } from "../../browser-pane/browser-pane-cookie-jar.js";
import { BrowserCookieImporter } from "../../browser-pane/cookie-import/browser-cookie-import.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";

describe("handleWorkspaceScanTool in a chat session root", () => {
  it("serves artifacts/ html_path from the session root and reports the same path", async () => {
    // The chat session folder is the workspace root — no logical → physical mapping.
    const sessionRoot = path.join(await makeTempDir("mokun-scan-chat-"), "chats", "sess-scan");
    const htmlRel = path.join("artifacts", "demo", "index.html");
    await mkdir(path.dirname(path.join(sessionRoot, htmlRel)), { recursive: true });
    await writeFile(
      path.join(sessionRoot, htmlRel),
      "<!doctype html><html><body><h1>Demo</h1><script>window.ok = true;</script></body></html>",
      "utf8"
    );

    const raw = await handleWorkspaceScanTool("workspace_web_smoke", sessionRoot, {
      html_path: "artifacts/demo/index.html"
    });
    expect(raw).toBeTruthy();
    const result = JSON.parse(raw!) as { html_path?: string; summary?: string };
    expect(result.html_path).toBe("artifacts/demo/index.html");
    expect(result.summary).not.toContain("No index.html");
    expect(raw).not.toContain("chats/");
  });
});

describe("workspace_browser_verify with shared sign-in state", () => {
  it("refuses session state for a non-local page and names the way on", async () => {
    const raw = await handleWorkspaceScanTool("workspace_browser_verify", "/ws", {
      url: "https://bank.example/account",
      storage_state: "session"
    });
    const result = JSON.parse(raw!) as { success: boolean; summary: string };
    expect(result.success).toBe(false);
    expect(result.summary).toContain("[BLOCKED: signed_in_state]");
    expect(result.summary).toContain("needs the user's approval");
    expect(result.summary).toContain("ask the user");
  });
});

describe("resolvePaneVerifyState (storage_state: session)", () => {
  async function paneJarWithCookie() {
    const jar = new BrowserPaneCookieJar({
      filePath: null,
      store: null,
      importer: new BrowserCookieImporter({
        discover: () => [
          {
            id: "chrome:Default",
            browser: "chrome",
            browserName: "Google Chrome",
            profileName: "",
            engine: "chromium",
            cookiesPath: "/x",
            lastUsedMs: 1
          }
        ],
        read: async () => ({
          cookies: [
            {
              name: "session",
              value: "T",
              domain: ".example.com",
              path: "/",
              expires: -1,
              httpOnly: true,
              secure: true,
              sameSite: "Lax"
            }
          ],
          unreadable: 0
        })
      })
    });
    const scan = await jar.importer.scan("chrome:Default");
    await jar.importCookies(scan.token, ["example.com"], false);
    return jar;
  }

  it("is absent without a pane (incognito, headless) and unless the call opts in", async () => {
    expect(await resolvePaneVerifyState({}, {})).toBeUndefined();
    expect(await resolvePaneVerifyState({ storage_state: "session" }, {})).toBeUndefined();
    const jar = await paneJarWithCookie();
    const deps = { browserPane: { cookies: jar } as unknown as BrowserPaneHost };
    expect(await resolvePaneVerifyState({}, deps)).toBeUndefined();
    expect(await resolvePaneVerifyState({ storage_state: "none" }, deps)).toBeUndefined();
  });

  it("hands over the approved site's sign-in, and only that site's", async () => {
    const jar = await paneJarWithCookie();
    const url = "https://app.example.com/account";
    const state = await withEgressApproval({ kind: "signed_in_state", url }, () =>
      resolvePaneVerifyState(
        { storage_state: "session", url },
        { browserPane: { cookies: jar } as unknown as BrowserPaneHost }
      )
    );
    const seeded: string[] = [];
    const foreign = {
      async addCookies(cookies: Array<{ name: string }>) {
        for (const cookie of cookies) seeded.push(cookie.name);
      }
    } as unknown as BrowserContext;
    await state?.applyState!(foreign);
    expect(seeded).toEqual(["session"]);
    // Approval for one URL does not widen a call that names another.
    const elsewhere = await withEgressApproval({ kind: "signed_in_state", url }, () =>
      resolvePaneVerifyState(
        { storage_state: "session", url: "https://other.test-site.net/" },
        { browserPane: { cookies: jar } as unknown as BrowserPaneHost }
      )
    );
    const none: string[] = [];
    await elsewhere?.applyState!({
      async addCookies(cookies: Array<{ name: string }>) {
        for (const cookie of cookies) none.push(cookie.name);
      }
    } as unknown as BrowserContext);
    expect(none).toEqual([]);
  });

  it("never hands a real site's sign-in to verify, even when opted in", async () => {
    const jar = await paneJarWithCookie();
    const state = await resolvePaneVerifyState(
      { storage_state: "session" },
      { browserPane: { cookies: jar } as unknown as BrowserPaneHost }
    );
    expect(state).toBeDefined();
    const seeded: string[] = [];
    const foreign = {
      async addCookies(cookies: Array<{ name: string }>) {
        for (const cookie of cookies) seeded.push(cookie.name);
      }
    } as unknown as BrowserContext;
    await state?.applyState!(foreign);
    expect(seeded).toEqual([]);
  });

  it("applies loopback cookies read-only and drops the rest of the snapshot", async () => {
    const jar = await paneJarWithCookie();
    await jar.importer.scan("chrome:Default");
    const live = jar as unknown as { cookies: Map<string, unknown> };
    live.cookies.set("local", {
      name: "dev_session",
      value: "L",
      domain: "localhost",
      path: "/",
      expires: -1,
      httpOnly: false,
      secure: false,
      sameSite: "Lax"
    });
    const state = await resolvePaneVerifyState(
      { storage_state: "session" },
      { browserPane: { cookies: jar } as unknown as BrowserPaneHost }
    );
    const seeded = new Map<string, string>();
    const foreign = {
      async addCookies(cookies: Array<{ name: string; value: string }>) {
        for (const cookie of cookies) seeded.set(cookie.name, cookie.value);
      }
    } as unknown as BrowserContext;
    await state?.applyState!(foreign);
    expect([...seeded.keys()]).toEqual(["dev_session"]);
  });
});
