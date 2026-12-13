import { describe, expect, it } from "vitest";

import { egressAskOf, isEgressApproved, withEgressApproval } from "./egress-approval.js";

const call = (args: Record<string, unknown>) => JSON.stringify(args);

describe("egressAskOf", () => {
  it("asks for session state on a non-local verify page only", () => {
    expect(
      egressAskOf(
        "workspace_browser_verify",
        call({ url: "https://bank.example/a", storage_state: "session" })
      )
    ).toEqual({ kind: "signed_in_state", url: "https://bank.example/a" });
    for (const args of [
      { url: "https://bank.example/a" },
      { url: "https://bank.example/a", storage_state: "none" },
      { url: "http://localhost:5173/", storage_state: "session" },
      { html_path: "index.html", storage_state: "session" }
    ]) {
      expect(
        egressAskOf("workspace_browser_verify", call(args)),
        JSON.stringify(args)
      ).toBeUndefined();
    }
  });

  it("asks for a non-local url probe, through the frontdoor or the legacy name", () => {
    expect(
      egressAskOf(
        "shell_task",
        call({ action: "wait", wait_for: "url", url: " http://10.0.0.5:8080/ " })
      )
    ).toEqual({ kind: "url_probe", url: "http://10.0.0.5:8080/" });
    expect(egressAskOf("shell_wait", call({ url: "https://example.com/" }))).toEqual({
      kind: "url_probe",
      url: "https://example.com/"
    });
    for (const [tool, args] of [
      ["shell_task", { action: "wait", wait_for: "url", url: "http://127.0.0.1:3000/" }],
      ["shell_task", { action: "wait", wait_for: "port", port: 3000 }],
      ["shell_task", { action: "read", url: "https://example.com/" }],
      ["shell_task", { action: "wait", wait_for: "url", url: "file:///etc/passwd" }]
    ] as const) {
      expect(egressAskOf(tool, call(args)), JSON.stringify(args)).toBeUndefined();
    }
  });
});

describe("withEgressApproval", () => {
  it("approves exactly the kind and url it was given, inside the call only", async () => {
    const ask = { kind: "url_probe", url: "https://example.com/" } as const;
    expect(isEgressApproved("url_probe", ask.url)).toBe(false);
    await withEgressApproval(ask, async () => {
      await Promise.resolve();
      expect(isEgressApproved("url_probe", " https://example.com/ ")).toBe(true);
      expect(isEgressApproved("url_probe", "https://evil.example/")).toBe(false);
      expect(isEgressApproved("signed_in_state", ask.url)).toBe(false);
    });
    expect(isEgressApproved("url_probe", ask.url)).toBe(false);
  });

  it("is no approval without an ask", async () => {
    await withEgressApproval(undefined, async () => {
      expect(isEgressApproved("url_probe", "https://example.com/")).toBe(false);
    });
  });
});
