import { describe, expect, it } from "vitest";
import { admitPaneAddress } from "./browser-pane-admit.js";
import { BrowserPaneLocalFiles } from "./browser-pane-local-files.js";
import { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";
import { resolveBrowserSearchTemplate } from "./browser-pane-search-engines.js";

const deps = () => ({
  localFiles: new BrowserPaneLocalFiles(),
  guard: new BrowserPaneNetworkGuard(async () => ["93.184.216.34"])
});

describe("admitPaneAddress search", () => {
  it("opens the chosen engine's results for a phrase typed by the user", async () => {
    const searchTemplate = resolveBrowserSearchTemplate("google", "");
    const admitted = await admitPaneAddress(deps(), "best pizza", "user", { searchTemplate });
    expect(admitted).toEqual({
      ok: true,
      url: "https://www.google.com/search?q=best%20pizza",
      label: "www.google.com"
    });
  });

  it("refuses the same phrase from the agent", async () => {
    const searchTemplate = resolveBrowserSearchTemplate("google", "");
    const admitted = await admitPaneAddress(deps(), "best pizza", "agent", { searchTemplate });
    expect(admitted.ok).toBe(false);
  });
});

describe("admitPaneAddress from a paired phone", () => {
  const remote = { remote: true };

  it.each(["file:///Users/pat/.ssh/id_rsa", "/etc/hosts", "~/notes.html"])(
    "refuses the local target %s",
    async (target) => {
      const admitted = await admitPaneAddress(deps(), target, "user", remote);
      expect(admitted.ok).toBe(false);
    }
  );

  it.each(["http://169.254.169.254/latest/meta-data", "http://192.168.1.10/"])(
    "applies the agent's network guard to %s",
    async (target) => {
      const admitted = await admitPaneAddress(deps(), target, "user", remote);
      expect(admitted.ok).toBe(false);
    }
  );

  it("still opens a public page, and the Mac's own user is unchanged", async () => {
    expect((await admitPaneAddress(deps(), "https://example.com/", "user", remote)).ok).toBe(true);
    expect((await admitPaneAddress(deps(), "http://192.168.1.10/", "user", {})).ok).toBe(true);
  });
});
