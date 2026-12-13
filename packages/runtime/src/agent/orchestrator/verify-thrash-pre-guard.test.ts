import { describe, expect, it, vi } from "vitest";

import { buildVerifyThrashRecoveryMode } from "../behavioral-bug-policy.js";
import { LoopTurnContext } from "./loop-turn-context.js";
import {
  applyVerifyThrashPreGuard,
  shouldBlockBrowserVerifyForThrash
} from "./verify-thrash-pre-guard.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";

function browserVerifyCall(htmlPath: string): ProviderToolCall {
  return {
    id: "call-1",
    type: "function",
    function: {
      name: "workspace_browser_verify",
      arguments: JSON.stringify({ html_path: htmlPath })
    }
  };
}

describe("verify-thrash-pre-guard", () => {
  it("blocks browser verify when verify_thrash recovery is active and script unread", () => {
    const loopCtx = new LoopTurnContext();
    expect(
      loopCtx.armRecoveryMode(buildVerifyThrashRecoveryMode({ htmlPath: "index.html" })).outcome
    ).toBe("armed");

    const decision = shouldBlockBrowserVerifyForThrash({
      loopCtx,
      workspaceRoot: "/tmp/ws",
      htmlPath: "index.html"
    });
    expect(decision.block).toBe(true);
    expect(decision.refusal?.body).toContain("workspace_read");
  });

  it("allows browser verify after the html path was read", () => {
    const loopCtx = new LoopTurnContext();
    expect(
      loopCtx.armRecoveryMode(buildVerifyThrashRecoveryMode({ htmlPath: "index.html" })).outcome
    ).toBe("armed");
    loopCtx.filesReadThisSession.add("index.html");

    const decision = shouldBlockBrowserVerifyForThrash({
      loopCtx,
      workspaceRoot: "/tmp/ws",
      htmlPath: "index.html"
    });
    expect(decision.block).toBe(false);
  });

  it.each([
    ["./index.html", "index.html"],
    ["/tmp/ws/index.html", "index.html"],
    ["index.html", "./index.html"],
    ["index.html", "/tmp/ws/index.html"]
  ])("treats html_path %s as satisfied by a read of %s", (htmlPath, readPath) => {
    const loopCtx = new LoopTurnContext();
    expect(loopCtx.armRecoveryMode(buildVerifyThrashRecoveryMode({ htmlPath })).outcome).toBe(
      "armed"
    );
    loopCtx.filesReadThisSession.add(readPath);

    const decision = shouldBlockBrowserVerifyForThrash({
      loopCtx,
      workspaceRoot: "/tmp/ws",
      htmlPath
    });
    expect(decision.block).toBe(false);
  });

  it("keeps blocking when only a different file with the same basename was read", () => {
    const loopCtx = new LoopTurnContext();
    expect(
      loopCtx.armRecoveryMode(buildVerifyThrashRecoveryMode({ htmlPath: "index.html" })).outcome
    ).toBe("armed");
    loopCtx.filesReadThisSession.add("docs/index.html");

    const decision = shouldBlockBrowserVerifyForThrash({
      loopCtx,
      workspaceRoot: "/tmp/ws",
      htmlPath: "index.html"
    });
    expect(decision.block).toBe(true);
  });

  it("drops blocked verify calls from the batch", () => {
    const loopCtx = new LoopTurnContext();
    expect(
      loopCtx.armRecoveryMode(buildVerifyThrashRecoveryMode({ htmlPath: "index.html" })).outcome
    ).toBe("armed");

    const blocked: string[] = [];
    const result = applyVerifyThrashPreGuard({
      regularCalls: [browserVerifyCall("index.html")],
      loopCtx,
      workspaceRoot: "/tmp/ws",
      guard: (_tc, refusal) => {
        blocked.push(refusal.body);
        return true;
      },
      addSystemMessage: vi.fn(),
      addStructuredControl: vi.fn()
    });

    expect(result.regularCalls).toHaveLength(0);
    expect(blocked[0]).toContain("workspace_read");
    expect(loopCtx.activeRecoveryMode?.suggestedTools).toContain("workspace_read");
  });
});
