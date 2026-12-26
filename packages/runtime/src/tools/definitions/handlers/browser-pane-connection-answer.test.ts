import { describe, expect, it, vi } from "vitest";

import type {
  BrowserPaneConnection,
  BrowserPaneConnectionState
} from "../../browser-pane/browser-pane-connection.js";
import { BrowserPaneDrive } from "../../browser-pane/browser-pane-drive.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { handleBrowserPaneTool } from "./browser-pane-tool-handlers.js";

const WAITING =
  "Mokun opened a page in Microsoft Edge asking the user to allow the connection. Ask them to press Allow there.";

type Tab = { id: string; title: string; url: string; active: boolean };
const BLANK: Tab = { id: "tab-1", title: "", url: "about:blank", active: true };
const LENT: Tab = { id: "tab-1", title: "Beds", url: "https://garden.example/beds", active: true };

/** The user's own browser as the handler sees it: `newTab` connects, holding `tabs`, or fails with `refusal`. */
function userBrowser(offer: { tabs?: Tab[]; lent?: boolean; refusal?: string; others?: string[] }) {
  let browser = "Microsoft Edge";
  let state: BrowserPaneConnectionState = "not_connected";
  let connects = 0;
  let open = false;
  const ok = () => ({ ok: true, url: offer.tabs?.[0]?.url ?? "", title: "" });
  const connect = vi.fn(async () => {
    if (offer.refusal) {
      state = "awaiting_user";
      return { ok: false, url: "", title: "", error: offer.refusal };
    }
    if (!open) connects += 1;
    open = true;
    state = "connected";
    return ok();
  });
  const connection: BrowserPaneConnection = {
    get state() {
      return state;
    },
    get connects() {
      return connects;
    },
    get browser() {
      return browser;
    },
    tabGroup: "Mokun 2",
    others: offer.others ?? [],
    choose: async (name) => {
      if (![browser, ...(offer.others ?? [])].includes(name)) return { refusal: `No ${name}.` };
      const moves = name !== browser;
      browser = name;
      return { moves };
    },
    noteCall: vi.fn()
  };
  const host = {
    engine: { connection },
    isOpen: () => open,
    holdsBorrowedTab: () => open && offer.lent === true,
    state: () => (open ? { ...LENT, tabs: offer.tabs ?? [] } : null),
    blockingPrompt: () => null,
    developerMode: () => true,
    drive: new BrowserPaneDrive(() => undefined),
    recorder: { noteSnapshot: vi.fn(), isActive: () => false, add: vi.fn() },
    newTab: connect,
    navigate: connect,
    click: vi.fn(async () => ok()),
    close: vi.fn(async () => {
      open = false;
      state = "connection_ended";
    }),
    snapshot: vi.fn(async () => ({ url: LENT.url, title: LENT.title, snapshot: "- heading" }))
  };
  const drop = () => {
    open = false;
    state = "connection_ended";
  };
  // The fake answers the agent's calls itself, so one set of spies serves both.
  Object.assign(host, { agent: host });
  return { host: host as unknown as BrowserPaneHost & typeof host, connect, drop };
}

function pane(open: boolean): BrowserPaneHost {
  return {
    engine: {},
    isOpen: () => open,
    state: () => null,
    blockingPrompt: () => null,
    developerMode: () => true,
    drive: new BrowserPaneDrive(() => undefined),
    recorder: { isActive: () => false }
  } as unknown as BrowserPaneHost;
}

async function call(
  action: string,
  host: BrowserPaneHost,
  otherBrowser?: () => BrowserPaneHost | undefined,
  value?: string
) {
  const args = {
    action,
    ...(value ? { value } : {}),
    ...(action === "click" ? { target: { ref: "e1" } } : {})
  };
  const raw = await handleBrowserPaneTool(
    "browser",
    action === "navigate" ? { ...args, url: "https://garden.example" } : args,
    host,
    otherBrowser ? { otherBrowser } : {}
  );
  return JSON.parse(raw ?? "null") as Record<string, unknown> & {
    connection?: { state: string; browser?: string; note?: string };
  };
}

describe("tabs in the user's own browser", () => {
  it("connects before it answers, and says how a tab is shared when none was", async () => {
    const { host, connect } = userBrowser({ tabs: [BLANK] });
    const answer = await call("tabs", host);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(answer).toMatchObject({
      success: true,
      tabs: [{ tab: "tab-1", url: "about:blank" }],
      connection: { state: "connected", browser: "Microsoft Edge" }
    });
    expect(answer.connection?.note).toMatch(
      /shared no tab.*Microsoft Edge.*orange tab group "Mokun 2"/
    );
    expect(answer.connection?.note).toMatch(/extension store cannot be shared/);
  });

  it("lists a shared tab without advice", async () => {
    const { host } = userBrowser({ tabs: [LENT], lent: true });
    const answer = await call("tabs", host);
    expect(answer.tabs).toMatchObject([{ title: "Beds" }]);
    expect(answer.connection).toEqual({ state: "connected", browser: "Microsoft Edge" });
  });

  it("is no success while the user has not allowed it", async () => {
    const answer = await call("tabs", userBrowser({ refusal: WAITING }).host);
    expect(answer).toMatchObject({
      success: false,
      error: WAITING,
      connection: { state: "awaiting_user" }
    });
  });
});

describe("several browsers with the extension", () => {
  it("names the others and how to go there", async () => {
    const { host } = userBrowser({ tabs: [LENT], lent: true, others: ["Google Chrome"] });
    const answer = await call("tabs", host);
    expect(answer.connection?.note).toMatch(/also in Google Chrome.*value "Google Chrome"/);
  });

  it("moves to the one the call names, and stays when it is there already", async () => {
    const { host } = userBrowser({ tabs: [BLANK], others: ["Google Chrome"] });
    await call("tabs", host);
    await call("tabs", host, undefined, "Microsoft Edge");
    expect(host.close).not.toHaveBeenCalled();
    const moved = await call("tabs", host, undefined, "Google Chrome");
    expect(host.close).toHaveBeenCalledTimes(1);
    expect(moved.connection).toMatchObject({ state: "connected", browser: "Google Chrome" });
  });

  it("keeps the connection when the named one has no extension", async () => {
    const { host } = userBrowser({ tabs: [BLANK] });
    await call("tabs", host);
    expect(await call("tabs", host, undefined, "Vivaldi")).toMatchObject({
      success: false,
      error: "No Vivaldi."
    });
    expect(host.close).not.toHaveBeenCalled();
  });
});

describe("a call before the connection", () => {
  it("connects for a look, reads nothing yet and names the tabs", async () => {
    const { host } = userBrowser({ tabs: [LENT], lent: true });
    const first = await call("snapshot", host);
    expect(first).toMatchObject({ success: false, tabs: [{ title: "Beds" }] });
    expect(first.error).toMatch(/connected to Microsoft Edge just now.*Call snapshot again/);
    expect(host.snapshot).not.toHaveBeenCalled();
    // The rules now know the page; the same call reads it, and the connection is no longer news.
    const second = await call("snapshot", host);
    expect(second).toMatchObject({ success: true, snapshot: "- heading" });
    expect(second.connection).toBeUndefined();
  });

  it("never acts on a page the permission rules did not see", async () => {
    const { host, connect } = userBrowser({ tabs: [LENT], lent: true });
    const answer = await call("click", host);
    expect(answer.success).toBe(false);
    expect(answer.error).toMatch(/nothing was done.*Call tabs/);
    expect(connect).not.toHaveBeenCalled();
    expect(host.click).not.toHaveBeenCalled();
  });

  it("puts browser, state and tabs on the first navigate", async () => {
    const answer = await call("navigate", userBrowser({ tabs: [BLANK] }).host);
    expect(answer).toMatchObject({
      success: true,
      tabs: [{ tab: "tab-1" }],
      connection: { state: "connected", browser: "Microsoft Edge" }
    });
  });
});

describe("a connection that ended", () => {
  it("is named, and the next one says that earlier tabs are gone", async () => {
    const { host, drop } = userBrowser({ tabs: [BLANK] });
    await call("tabs", host);
    drop();
    const lost = await call("click", host);
    expect(lost.connection).toMatchObject({ state: "connection_ended" });
    const again = await call("tabs", host);
    expect(again.connection?.note).toMatch(/new connection: tabs from the earlier one/);
  });

  it("is told from closing the user's browser", async () => {
    const { host } = userBrowser({ tabs: [LENT], lent: true });
    expect((await call("close", host)).detail).toMatch(/no connection/);
    await call("tabs", host);
    expect((await call("close", host)).detail).toBe(
      "Disconnected from Microsoft Edge. Every tab stays open there."
    );
  });
});

describe("a call to the wrong browser", () => {
  it("names the one where a page is open", async () => {
    const { host } = userBrowser({ tabs: [LENT], lent: true });
    await call("tabs", host);
    expect((await call("snapshot", pane(false), () => host)).error).toMatch(/engine "chrome"/);
    expect((await call("tabs", pane(false), () => host)).note).toMatch(/engine "chrome"/);
    const idle = userBrowser({});
    expect((await call("click", idle.host, () => pane(true))).error).toMatch(/leave engine out/);
  });

  it("stays quiet when no page is open anywhere", async () => {
    const answer = await call("snapshot", pane(false), () => userBrowser({}).host);
    expect(answer.error).toBe("No page is open in the browser. Navigate to a URL first.");
  });
});
