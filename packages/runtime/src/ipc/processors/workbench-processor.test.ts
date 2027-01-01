import { BrowserPaneDrive } from "../../tools/browser-pane/browser-pane-drive.js";
import { writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildPlacesPresentation } from "../../agent/presentation/places.js";
import { AgentStore } from "../../agent/store/agent-store.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { BrowserPaneCookieJar } from "../../tools/browser-pane/browser-pane-cookie-jar.js";
import type { BrowserPaneHost } from "../../tools/browser-pane/browser-pane-host.js";
import { BrowserCookieImporter } from "../../tools/browser-pane/cookie-import/browser-cookie-import.js";
import { saveWorkflow } from "../../tools/browser-pane/browser-pane-workflows.js";
import {
  BrowserCookieImportError,
  type BrowserCookieSource
} from "../../tools/browser-pane/cookie-import/browser-cookie-types.js";
import { handleWorkbenchAction } from "./workbench-processor.js";

function sideTaskRow(): StoreMessage {
  return {
    id: "tool-1",
    order: 1,
    role: "tool",
    text: "",
    createdAt: 1,
    toolName: "suggest_side_task",
    presentation: {
      kind: "tool",
      phase: "completed",
      title: "Suggested task",
      summary: "",
      icon: "write",
      sideTask: {
        title: "Remove dead option",
        summary: "s",
        prompt: "Delete the option",
        status: "offered"
      }
    }
  };
}

function setup(startSideTask?: IpcServerDeps["startSideTask"]) {
  const store = new AgentStore({ sessionId: "chat-a" });
  store.setState((prev) => ({ ...prev, messages: [sideTaskRow()] }));
  const deps = { store, ...(startSideTask ? { startSideTask } : {}) } as unknown as IpcServerDeps;
  const broadcastState = vi.fn();
  return { store, deps, broadcastState };
}

describe("workbench processor — pull request care", () => {
  const options = { fixChecks: true, answerComments: false, pushWithoutAsking: false };

  it("hands the choice, or its end, to the host for the chat it is about", async () => {
    const { deps, broadcastState } = setup();
    const set = vi.fn(async () => ({ success: true }));
    deps.setPullRequestCare = set;
    const send = (params: unknown) =>
      handleWorkbenchAction({ deps, broadcastState }, "setPullRequestCare", params);
    expect(await send({ options })).toEqual({ handled: true, result: { success: true } });
    await send({ options: null });
    expect(set.mock.calls).toEqual([
      ["chat-a", options],
      ["chat-a", null]
    ]);
  });

  it("refuses a malformed choice instead of ending the care", async () => {
    const { deps, broadcastState } = setup();
    const set = vi.fn(async () => ({ success: true }));
    deps.setPullRequestCare = set;
    const reply = await handleWorkbenchAction({ deps, broadcastState }, "setPullRequestCare", {
      options: { fixChecks: "yes" }
    });
    expect(reply).toMatchObject({ result: { success: false } });
    expect(set).not.toHaveBeenCalled();
  });
});

describe("workbench processor — side tasks", () => {
  it("starts the task once and records the new session on the chip", async () => {
    const start = vi.fn(async () => ({ sessionId: "chat-b" }));
    const { store, deps, broadcastState } = setup(start);
    const first = await handleWorkbenchAction({ deps, broadcastState }, "startSideTask", {
      messageId: "tool-1"
    });
    expect(first).toEqual({ handled: true, result: { success: true, sessionId: "chat-b" } });
    expect(start).toHaveBeenCalledWith({ prompt: "Delete the option", fromSessionId: "chat-a" });
    expect(store.getState().messages[0]?.presentation?.sideTask).toMatchObject({
      status: "started",
      sessionId: "chat-b"
    });

    const again = await handleWorkbenchAction({ deps, broadcastState }, "startSideTask", {
      messageId: "tool-1"
    });
    expect(again).toEqual({ handled: true, result: { success: true, sessionId: "chat-b" } });
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("dismisses a chip and refuses unknown ids", async () => {
    const { store, deps, broadcastState } = setup();
    await handleWorkbenchAction({ deps, broadcastState }, "dismissSideTask", {
      messageId: "tool-1"
    });
    expect(store.getState().messages[0]?.presentation?.sideTask?.status).toBe("dismissed");
    const missing = await handleWorkbenchAction({ deps, broadcastState }, "dismissSideTask", {
      messageId: "nope"
    });
    expect(missing).toMatchObject({ handled: true, result: { success: false } });
  });

  it("stores an e-mail edit on the card with a fresh mailto URL and no history write", async () => {
    const { store, deps, broadcastState } = setup();
    store.setState((prev) => ({
      ...prev,
      messages: [
        ...prev.messages,
        {
          ...prev.messages[0]!,
          id: "tool-2",
          toolName: "draft_email",
          presentation: {
            kind: "tool",
            phase: "completed",
            title: "Drafted email",
            summary: "",
            icon: "write",
            emailDraft: {
              to: [],
              cc: [],
              bcc: [],
              subject: "Hi",
              body: "x",
              mailtoUrl: "mailto:?subject=Hi&body=x"
            }
          }
        }
      ]
    }));
    const before = store.getState().messages.length;
    const result = await handleWorkbenchAction({ deps, broadcastState }, "updateEmailDraft", {
      messageId: "tool-2",
      draft: {
        to: "a@example.com; b@example.org",
        cc: [],
        bcc: [],
        subject: "Grüße",
        body: "Hallo\nWelt"
      }
    });
    expect(result).toEqual({
      handled: true,
      result: {
        success: true,
        mailtoUrl: "mailto:a@example.com,b@example.org?subject=Gr%C3%BC%C3%9Fe&body=Hallo%0D%0AWelt"
      }
    });
    const draft = store.getState().messages[1]?.presentation?.emailDraft;
    expect(draft).toMatchObject({
      to: ["a@example.com", "b@example.org"],
      subject: "Grüße",
      body: "Hallo\nWelt"
    });
    expect(typeof draft?.editedAt).toBe("number");
    expect(store.getState().messages).toHaveLength(before);
    expect(broadcastState).toHaveBeenCalledTimes(1);

    const missing = await handleWorkbenchAction({ deps, broadcastState }, "updateEmailDraft", {
      messageId: "tool-1",
      draft: {}
    });
    expect(missing).toMatchObject({ handled: true, result: { success: false } });
    expect(broadcastState).toHaveBeenCalledTimes(1);
  });

  it("ignores methods outside the workbench set", async () => {
    const { deps, broadcastState } = setup();
    expect(await handleWorkbenchAction({ deps, broadcastState }, "sendMessage", {})).toEqual({
      handled: false
    });
  });

  it("reports a missing browser instead of throwing", async () => {
    const { deps, broadcastState } = setup();
    const result = await handleWorkbenchAction({ deps, broadcastState }, "browserPaneResize", {
      width: 900,
      height: 700
    });
    expect(result).toMatchObject({ handled: true, result: { success: false } });
  });

  it("routes the tab strip through browserPaneNavigate", async () => {
    const ok = { ok: true, url: "", title: "" };
    const host = {
      newTab: vi.fn(async () => ok),
      selectTab: vi.fn(async () => ok),
      closeTab: vi.fn(async () => ({
        ok: false,
        url: "",
        title: "",
        error: "That tab is no longer open."
      }))
    };
    const { deps, broadcastState } = setup();
    const withBrowser = { ...deps, getBrowserPane: () => host } as unknown as IpcServerDeps;
    const run = (params: Record<string, unknown>) =>
      handleWorkbenchAction({ deps: withBrowser, broadcastState }, "browserPaneNavigate", params);
    expect(await run({ action: "newTab", url: "example.com" })).toMatchObject({
      result: { success: true }
    });
    expect(host.newTab).toHaveBeenCalledWith("example.com", "user", {});
    await run({ action: "newTab" });
    expect(host.newTab).toHaveBeenLastCalledWith(undefined, "user", {});
    await run({ action: "selectTab", tabId: "tab-2" });
    expect(host.selectTab).toHaveBeenCalledWith("tab-2", "user");
    expect(await run({ action: "closeTab", tabId: "tab-9" })).toMatchObject({
      result: { success: false, error: "That tab is no longer open." }
    });
  });

  it("marks a paired phone's address-bar navigation as remote", async () => {
    const ok = { ok: true, url: "", title: "" };
    const host = { navigate: vi.fn(async () => ok), newTab: vi.fn(async () => ok) };
    const { deps, broadcastState } = setup();
    const withBrowser = { ...deps, getBrowserPane: () => host } as unknown as IpcServerDeps;
    const run = (params: Record<string, unknown>) =>
      handleWorkbenchAction(
        { deps: withBrowser, broadcastState, remote: true },
        "browserPaneNavigate",
        params
      );
    await run({ url: "https://example.com" });
    expect(host.navigate).toHaveBeenCalledWith("https://example.com", "user", { remote: true });
    await run({ action: "newTab", url: "https://example.com" });
    expect(host.newTab).toHaveBeenCalledWith("https://example.com", "user", { remote: true });
  });

  it("answers a certificate warning through browserPaneNavigate, as the user", async () => {
    const ok = { ok: true, url: "", title: "" };
    const host = {
      proceedCertificate: vi.fn(async () => ok),
      dismissCertificate: vi.fn(),
      navigate: vi.fn(async () => ok)
    };
    const { deps, broadcastState } = setup();
    const withBrowser = { ...deps, getBrowserPane: () => host } as unknown as IpcServerDeps;
    const run = (params: Record<string, unknown>) =>
      handleWorkbenchAction({ deps: withBrowser, broadcastState }, "browserPaneNavigate", params);
    expect(await run({ action: "proceedUnsafe" })).toMatchObject({ result: { success: true } });
    expect(host.proceedCertificate).toHaveBeenCalledTimes(1);
    expect(await run({ action: "dismissWarning" })).toMatchObject({ result: { success: true } });
    expect(host.dismissCertificate).toHaveBeenCalledTimes(1);
    expect(host.navigate).not.toHaveBeenCalled();
  });

  it.each([
    ["showPhone", "mobile"],
    ["showTablet", "tablet"],
    ["showDesktop", "desktop"],
    ["resetEmulation", "fit"]
  ])("shows the user's device choice %s as %s", async (action, preset) => {
    const showAs = vi.fn(async () => ({ ok: true, url: "", title: "" }));
    const host = { interactions: { showAs }, navigate: vi.fn() };
    const { deps, broadcastState } = setup();
    const withBrowser = { ...deps, getBrowserPane: () => host } as unknown as IpcServerDeps;
    const outcome = await handleWorkbenchAction(
      { deps: withBrowser, broadcastState },
      "browserPaneNavigate",
      { action }
    );
    expect(outcome).toMatchObject({ result: { success: true } });
    expect(showAs).toHaveBeenCalledExactlyOnceWith(preset);
    expect(host.navigate).not.toHaveBeenCalled();
  });

  it("admits a picked element as a composer attachment and toggles picking", async () => {
    const element = {
      tag: "button",
      role: "button",
      name: "Sign in",
      classes: [],
      attributes: {},
      text: "Sign in",
      textTruncated: false,
      html: "<button>Sign in</button>",
      htmlTruncated: false,
      rect: { x: 1, y: 2, width: 3, height: 4 },
      viewport: { width: 800, height: 600 },
      shadow: false,
      path: [{ tag: "button", nthOfType: 1, ofType: 1 }]
    };
    const host = {
      setPicking: vi.fn(async () => ({ ok: true, url: "", title: "" })),
      pickElementAt: vi.fn(async () => ({
        ok: true,
        element,
        url: "https://example.com/login",
        title: "Login"
      }))
    };
    const summary = { id: "att-1", label: "button · Sign in" };
    const admitReference = vi.fn(async () => summary);
    const { deps, broadcastState } = setup();
    const withBrowser = {
      ...deps,
      getBrowserPane: () => host,
      attachments: { admitReference }
    } as unknown as IpcServerDeps;
    const run = (params: Record<string, unknown>) =>
      handleWorkbenchAction({ deps: withBrowser, broadcastState }, "browserPanePick", params);

    expect(await run({ action: "start" })).toMatchObject({ result: { success: true } });
    expect(host.setPicking).toHaveBeenCalledWith(true);
    expect(await run({ action: "select" })).toMatchObject({ result: { success: false } });

    const picked = await run({ action: "select", x: 10, y: "20" });
    expect(host.pickElementAt).toHaveBeenCalledWith(10, 20);
    expect(picked).toEqual({
      handled: true,
      result: { success: true, id: "att-1", filename: "button · Sign in", attachment: summary }
    });
    const [admission] = admitReference.mock.calls[0] as unknown as [
      { sessionId: string; label: string; markdown: string; reference: Record<string, unknown> }
    ];
    expect(admission.sessionId).toBe("chat-a");
    expect(admission.label).toBe("button · Sign in");
    expect(admission.reference).toEqual({
      kind: "browser_element",
      url: "https://example.com/login",
      title: "Login",
      tag: "button",
      selector: "button",
      role: "button",
      name: "Sign in"
    });
    expect(admission.markdown).toContain("https://example.com/login");
    expect(admission.markdown).toContain("- CSS selector: `button`");

    await run({ action: "cancel" });
    expect(host.setPicking).toHaveBeenLastCalledWith(false);
  });
});

describe("workbench processor — browser cookie import", () => {
  const chrome: BrowserCookieSource = {
    id: "chrome:Default",
    browser: "chrome",
    browserName: "Google Chrome",
    profileName: "Mein Chrome",
    engine: "chromium",
    cookiesPath: "/x",
    lastUsedMs: 1
  };
  const secretCookie = {
    name: "user_session",
    value: "SECRET-TOKEN",
    domain: ".github.com",
    path: "/",
    expires: -1,
    httpOnly: true,
    secure: true,
    sameSite: "Lax" as const
  };

  function withJar(read: () => Promise<{ cookies: (typeof secretCookie)[]; unreadable: number }>) {
    const { deps, broadcastState } = setup();
    const cookies = new BrowserPaneCookieJar({
      filePath: null,
      store: null,
      importer: new BrowserCookieImporter({ discover: () => [chrome], read })
    });
    const withBrowser = {
      ...deps,
      getBrowserPane: () => ({ cookies }) as unknown as BrowserPaneHost
    } as IpcServerDeps;
    return (params: Record<string, unknown>) =>
      handleWorkbenchAction({ deps: withBrowser, broadcastState }, "browserPaneCookies", params);
  }

  it("lists sources, scans to sites and imports — never answering a cookie value", async () => {
    const run = withJar(async () => ({ cookies: [secretCookie], unreadable: 0 }));
    const sources = await run({ action: "sources" });
    expect(sources).toMatchObject({
      result: {
        success: true,
        sources: [
          { id: "chrome:Default", browserName: "Google Chrome", profileName: "Mein Chrome" }
        ],
        status: { persist: false, persistAvailable: false, cookies: 0 }
      }
    });
    const scan = await run({ action: "scan", sourceId: "chrome:Default" });
    expect(scan).toMatchObject({
      result: { success: true, sites: [{ site: "github.com", cookies: 1 }] }
    });
    expect(JSON.stringify(scan)).not.toContain("SECRET-TOKEN");
    const token = scan.handled ? (scan.result as { token: string }).token : "";
    const imported = await run({ action: "import", token, sites: ["github.com"], persist: true });
    expect(imported).toMatchObject({
      result: { success: true, imported: { cookies: 1, sites: 1 } }
    });
    expect(JSON.stringify(imported)).not.toContain("SECRET-TOKEN");
  });

  it("answers the importer's own refusal and a chat without a jar", async () => {
    const run = withJar(async () => {
      throw new BrowserCookieImportError("keychain_denied", "macOS did not unlock it.");
    });
    expect(await run({ action: "scan", sourceId: "chrome:Default" })).toEqual({
      handled: true,
      result: { success: false, code: "keychain_denied", error: "macOS did not unlock it." }
    });

    const { deps, broadcastState } = setup();
    const incognito = { ...deps, getBrowserPane: () => ({}) as BrowserPaneHost } as IpcServerDeps;
    const answer = await handleWorkbenchAction(
      { deps: incognito, broadcastState },
      "browserPaneCookies",
      {
        action: "sources"
      }
    );
    expect(answer).toMatchObject({ result: { success: false } });
  });
});

describe("workbench processor — clipboard input", () => {
  function withHost(userInput: BrowserPaneHost["userInput"]) {
    const { deps, broadcastState } = setup();
    const withBrowser = {
      ...deps,
      getBrowserPane: () => ({ userInput }) as unknown as BrowserPaneHost
    } as IpcServerDeps;
    return (event: unknown) =>
      handleWorkbenchAction({ deps: withBrowser, broadcastState }, "browserPaneInput", { event });
  }

  it("hands a paste to the pane and answers without text", async () => {
    const userInput = vi.fn(async () => ({}));
    const run = withHost(userInput);
    expect(await run({ kind: "paste", text: "Margaret Hamilton" })).toEqual({
      handled: true,
      result: { success: true }
    });
    expect(userInput).toHaveBeenCalledWith({ kind: "paste", text: "Margaret Hamilton" });
  });

  it("answers a copy with the page's selection", async () => {
    const run = withHost(async () => ({ text: "selected on the page" }));
    expect(await run({ kind: "copy" })).toEqual({
      handled: true,
      result: { success: true, text: "selected on the page" }
    });
  });
});

describe("workbench processor — page prompts", () => {
  function withHost(answerPrompt: BrowserPaneHost["answerPrompt"]) {
    const { deps, broadcastState } = setup();
    const withBrowser = {
      ...deps,
      getBrowserPane: () => ({ answerPrompt }) as unknown as BrowserPaneHost
    } as IpcServerDeps;
    return (params: Record<string, unknown>) =>
      handleWorkbenchAction({ deps: withBrowser, broadcastState }, "browserPanePrompt", params);
  }

  it("passes the user's answer through", async () => {
    const answer = vi.fn(async () => ({ ok: true }));
    const run = withHost(answer);
    expect(await run({ id: "prompt-1", accept: true, index: "2" })).toEqual({
      handled: true,
      result: { success: true }
    });
    expect(answer).toHaveBeenCalledWith("prompt-1", { accept: true, index: 2 });
  });

  it("uploads only existing files given by absolute path", async () => {
    const answer = vi.fn(async () => ({ ok: true }));
    const run = withHost(answer);
    const dir = await makeTempDir("mokun-prompt-files-");
    const file = path.join(dir, "cv.pdf");
    writeFileSync(file, "x");
    expect(await run({ id: "p", accept: true, files: [file] })).toMatchObject({
      result: { success: true }
    });
    expect(answer).toHaveBeenLastCalledWith("p", { accept: true, files: [file] });
    for (const files of [["relative.pdf"], [dir], [path.join(dir, "missing.pdf")], [file, 3]]) {
      expect(await run({ id: "p", accept: true, files })).toMatchObject({
        result: { success: false }
      });
    }
    expect(answer).toHaveBeenCalledTimes(1);
  });
});

describe("workbench processor — browser workflows", () => {
  function withHost(host: Record<string, unknown>, workspaceRoot: string) {
    const { deps, broadcastState } = setup();
    const withBrowser = {
      ...deps,
      workspaceRoot,
      getBrowserPane: () => host as unknown as BrowserPaneHost
    } as IpcServerDeps;
    return (method: string, params: unknown) =>
      handleWorkbenchAction({ deps: withBrowser, broadcastState }, method, params);
  }

  it("lists, records and replays workflows through the browser tool handler", async () => {
    const root = await makeTempDir("mokun-wf-ipc-");
    await saveWorkflow(root, {
      name: "Login",
      now: 3,
      steps: [{ action: "navigate", args: { url: "https://a.test" } }]
    });
    const navigate = vi.fn(async () => ({ ok: true, url: "https://a.test", title: "A" }));
    const startRecording = vi.fn();
    const recording = { name: "New", steps: [{ action: "reload", args: {} }] };
    const stopRecording = vi.fn(() => recording);
    const run = withHost(
      {
        recorder: {
          isActive: () => false,
          start: startRecording,
          peek: () => recording,
          stop: stopRecording
        },
        blockingPrompt: () => null,
        isOpen: () => true,
        engine: {},
        drive: new BrowserPaneDrive(() => undefined),
        navigate,
        state: () => ({ url: "https://a.test", title: "A" })
      },
      root
    );

    expect(await run("browserPaneWorkflows", {})).toMatchObject({
      handled: true,
      result: { success: true, workflows: [{ name: "Login", stepCount: 1, updatedAt: 3 }] }
    });
    expect(await run("browserPaneRunWorkflow", { name: "Login" })).toMatchObject({
      handled: true,
      result: { success: true, workflow: "Login", ran: 1 }
    });
    expect(navigate).toHaveBeenCalled();
    expect(await run("browserPaneRecord", { action: "start", name: "New" })).toMatchObject({
      handled: true,
      result: { success: true, workflow: "New" }
    });
    expect(startRecording).toHaveBeenCalledWith("New");
    expect(await run("browserPaneRecord", { action: "stop" })).toMatchObject({
      handled: true,
      result: { success: true, workflow: "New", steps: 1 }
    });
  });

  it("requires a name to run and a known action to record", async () => {
    const root = await makeTempDir("mokun-wf-ipc-");
    const run = withHost({}, root);
    expect(await run("browserPaneRunWorkflow", {})).toEqual({
      handled: true,
      result: { success: false, error: "name is required" }
    });
    expect(await run("browserPaneRecord", { action: "nope" })).toEqual({
      handled: true,
      result: { success: false, error: "action must be start or stop" }
    });
  });
});

describe("workbench processor — place lookup", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  async function placesSetup(settings: { mapLookupOnline?: boolean }, incognito = false) {
    const configDir = await makeTempDir("workbench-places-");
    const store = new AgentStore({ sessionId: "chat-p" });
    store.setState((prev) => ({
      ...prev,
      ...(incognito ? { incognito: true } : {}),
      messages: [
        {
          id: "tool-p",
          order: 1,
          role: "tool",
          text: "",
          createdAt: 1,
          toolName: "show_places",
          presentation: {
            kind: "tool",
            phase: "completed",
            title: "Places",
            summary: "",
            icon: "search",
            places: buildPlacesPresentation({
              places: [{ name: "Probe Cafe Twelve" }, { name: "Probe Bar Twelve" }]
            })
          }
        },
        { ...sideTaskRow(), id: "tool-other" }
      ]
    }));
    const deps = { store, configDir, getSettings: () => settings } as unknown as IpcServerDeps;
    return { store, deps, broadcastState: vi.fn() };
  }

  it("returns coordinates in card order without touching the message", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (url: string) => {
      const q = new URL(url).searchParams.get("q");
      return new Response(
        JSON.stringify(q === "Probe Cafe Twelve" ? [{ lat: "50.1", lon: "8.6" }] : [])
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const { store, deps, broadcastState } = await placesSetup({ mapLookupOnline: true }, true);
    const before = JSON.stringify(store.getState().messages);
    const pending = handleWorkbenchAction({ deps, broadcastState }, "resolvePlaces", {
      messageId: "tool-p"
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await pending).toEqual({
      handled: true,
      result: { success: true, coordinates: [{ lat: 50.1, lng: 8.6 }, null] }
    });
    expect(JSON.stringify(store.getState().messages)).toBe(before);
    expect(broadcastState).not.toHaveBeenCalled();
  });

  it("answers disabled without any request when the setting is off", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { deps, broadcastState } = await placesSetup({ mapLookupOnline: false });
    expect(
      await handleWorkbenchAction({ deps, broadcastState }, "resolvePlaces", {
        messageId: "tool-p"
      })
    ).toEqual({ handled: true, result: { success: false, reason: "disabled" } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses an unknown message and a message without a places card", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { deps, broadcastState } = await placesSetup({});
    for (const messageId of ["nope", "tool-other", undefined]) {
      expect(
        await handleWorkbenchAction({ deps, broadcastState }, "resolvePlaces", { messageId })
      ).toMatchObject({ handled: true, result: { success: false } });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
