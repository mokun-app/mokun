import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { EvidenceLedger } from "../evidence/evidence-ledger.js";
import { recordVerificationEvidence } from "../evidence/verification-evidence.js";
import { renderBlockedRefusal } from "../policy/steering-render.js";
import {
  classifyToolResultOutcome,
  looksLikePolicyBlockContent
} from "../../tools/tool-result/tool-result-outcome.js";
import type { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import { buildCachedVerifyRefusal, cachedVerifyPass } from "./verify-repeat-pre-guard.js";

function fakeLoop(): { ctx: LoopTurnContext; write: () => void } {
  let epoch = 0;
  const ctx = {
    evidenceLedger: new EvidenceLedger(),
    files: { writeEpoch: () => epoch }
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

/** The verify as the post-effects book it: a model-requested record on the current tree. */
async function ran(ctx: LoopTurnContext, call: ProviderToolCall, content: string): Promise<void> {
  await recordVerificationEvidence({
    ledger: ctx.evidenceLedger,
    workspaceRoot: await makeTempDir("mokun-verify-repeat-"),
    subjects: [],
    results: [{ name: call.function.name, content, args: call.function.arguments }],
    modelCall: { writeEpoch: ctx.files.writeEpoch() }
  });
}

describe("verify repeat answered from the ledger", () => {
  it("answers an identical repeat on an unchanged tree from the recorded pass", async () => {
    const { ctx } = fakeLoop();
    await ran(ctx, verifyCall({ html_path: "pages/shop/index.html", clicks: ["#add"] }), PASS);
    const hit = cachedVerifyPass(
      ctx,
      verifyCall({ clicks: ["#add"], html_path: "pages/shop/index.html" })
    );
    expect(hit?.htmlPath).toBe("pages/shop/index.html");
    expect(hit?.passes).toBe(1);
    const refusal = buildCachedVerifyRefusal(hit!.htmlPath, hit!);
    expect(refusal.code).toBe("verify_repeat_cached");
    expect(refusal.body).toMatch(/^This exact check already passed/);
    expect(refusal.body).toContain("Last result: Behavioral browser verify passed.");
    // A call the harness answered itself, not refused for a violation.
    const text = renderBlockedRefusal(refusal);
    expect(text).toMatch(
      /^\[TOOL OUTCOME\] status=not_run code=verify_repeat_cached path="pages\/shop\/index\.html" passes=1\n/
    );
    expect(text).not.toContain("[BLOCKED");
    expect(looksLikePolicyBlockContent(text)).toBe(true);
    expect(classifyToolResultOutcome(text).status).toBe("blocked");
  });

  it("drops the answer after any write and restarts the pass count", async () => {
    const { ctx, write } = fakeLoop();
    const call = verifyCall({ html_path: "pages/shop/index.html" });
    await ran(ctx, call, PASS);
    write();
    expect(cachedVerifyPass(ctx, call)).toBeNull();
    await ran(ctx, call, PASS);
    await ran(ctx, call, PASS);
    expect(cachedVerifyPass(ctx, call)?.passes).toBe(2);
  });

  it("never answers from a failure, a different check or a URL target", async () => {
    const { ctx } = fakeLoop();
    const call = verifyCall({ html_path: "pages/shop/index.html" });
    await ran(ctx, call, FAIL);
    expect(cachedVerifyPass(ctx, call)).toBeNull();
    await ran(ctx, call, PASS);
    expect(cachedVerifyPass(ctx, call)).not.toBeNull();
    await ran(ctx, call, FAIL);
    expect(cachedVerifyPass(ctx, call)).toBeNull();
    await ran(ctx, call, PASS);
    expect(
      cachedVerifyPass(ctx, verifyCall({ html_path: "pages/shop/index.html", clicks: ["#buy"] }))
    ).toBeNull();
    const url = verifyCall({ url: "http://localhost:5173/" });
    await ran(ctx, url, PASS);
    expect(cachedVerifyPass(ctx, url)).toBeNull();
  });

  it("does not answer from a harness-run or sub-agent record", async () => {
    const { ctx } = fakeLoop();
    const call = verifyCall({ html_path: "pages/shop/index.html" });
    await recordVerificationEvidence({
      ledger: ctx.evidenceLedger,
      workspaceRoot: await makeTempDir("mokun-verify-repeat-"),
      subjects: [],
      results: [{ name: call.function.name, content: PASS, args: call.function.arguments }]
    });
    expect(cachedVerifyPass(ctx, call)).toBeNull();
  });
});
