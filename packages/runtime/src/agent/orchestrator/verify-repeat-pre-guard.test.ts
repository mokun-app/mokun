import { describe, expect, it } from "vitest";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { renderBlockedRefusal } from "../steering-render.js";
import { classifyToolResultOutcome, looksLikePolicyBlockContent } from "../tool-result-outcome.js";
import type { LoopTurnContext } from "./loop-turn-context.js";
import {
  buildCachedVerifyRefusal,
  cachedVerifyPass,
  recordVerifyPass,
  type VerifyPassRecord
} from "./verify-repeat-pre-guard.js";

function fakeLoop(): { ctx: LoopTurnContext; write: () => void } {
  let epoch = 0;
  const ctx = {
    verifyPasses: new Map<string, VerifyPassRecord>(),
    writeEpoch: () => epoch
  } as unknown as LoopTurnContext;
  return { ctx, write: () => (epoch += 1) };
}

function verifyCall(args: Record<string, unknown>, id = "call-1"): ProviderToolCall {
  return {
    id,
    type: "function",
    function: { name: "workspace_browser_verify", arguments: JSON.stringify(args) }
  } as ProviderToolCall;
}

const PASS = JSON.stringify({ success: true, summary: "Behavioral browser verify passed." });
const FAIL = JSON.stringify({ success: false, summary: "assertion failed: #cart-count" });

describe("verify repeat cache", () => {
  it("answers an identical repeat on an unchanged tree from the cache", () => {
    const { ctx } = fakeLoop();
    const call = verifyCall({ html_path: "pages/shop/index.html", clicks: ["#add"] });
    recordVerifyPass(ctx, call, PASS);
    const hit = cachedVerifyPass(
      ctx,
      verifyCall({ clicks: ["#add"], html_path: "pages/shop/index.html" })
    );
    expect(hit?.htmlPath).toBe("pages/shop/index.html");
    expect(hit?.record.passes).toBe(1);
    const refusal = buildCachedVerifyRefusal(hit!.htmlPath, hit!.record);
    expect(refusal.code).toBe("verify_repeat_cached");
    expect(refusal.body).toMatch(/^This exact check already passed/);
    expect(refusal.body).toContain("Last result:");
    // A call the harness answered itself, not refused for a violation.
    const text = renderBlockedRefusal(refusal);
    expect(text).toMatch(
      /^\[TOOL OUTCOME\] status=not_run code=verify_repeat_cached path="pages\/shop\/index\.html" passes=1\n/
    );
    expect(text).not.toContain("[BLOCKED");
    expect(looksLikePolicyBlockContent(text)).toBe(true);
    expect(classifyToolResultOutcome(text).status).toBe("blocked");
  });

  it("drops the cache after any write and restarts the pass count", () => {
    const { ctx, write } = fakeLoop();
    const call = verifyCall({ html_path: "pages/shop/index.html" });
    recordVerifyPass(ctx, call, PASS);
    write();
    expect(cachedVerifyPass(ctx, call)).toBeNull();
    recordVerifyPass(ctx, call, PASS);
    expect(cachedVerifyPass(ctx, call)?.record.passes).toBe(1);
  });

  it("never caches a failure, a different check or a URL target", () => {
    const { ctx } = fakeLoop();
    const call = verifyCall({ html_path: "pages/shop/index.html" });
    recordVerifyPass(ctx, call, FAIL);
    expect(cachedVerifyPass(ctx, call)).toBeNull();
    recordVerifyPass(ctx, call, PASS);
    expect(
      cachedVerifyPass(ctx, verifyCall({ html_path: "pages/shop/index.html", clicks: ["#buy"] }))
    ).toBeNull();
    const url = verifyCall({ url: "http://localhost:5173/" });
    recordVerifyPass(ctx, url, PASS);
    expect(cachedVerifyPass(ctx, url)).toBeNull();
  });
});
