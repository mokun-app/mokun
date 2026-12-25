import { describe, expect, it, vi } from "vitest";
import { applyBrowserVerifyRecoveryEffects } from "./tool-call-post-effects-browser-verify.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { buildVerifyThrashRecoveryMode } from "../../behavioral-bug-policy.js";
import { buildExploreRecoveryMode } from "../../policy/recovery/recovery-mode.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";

function makeCtx(results: Array<{ name: string; id: string; content: string }>) {
  const retired: string[] = [];
  const loopCtx = new LoopTurnContext();
  const ctx = {
    loopCtx,
    workspaceRoot: "/ws",
    regularCalls: [],
    results,
    sink: {
      addSystemMessage: vi.fn(),
      addStructuredControl: vi.fn(),
      retireRunControl: (key: string) => retired.push(key)
    }
  } as unknown as PostEffectContext;
  return { ctx, loopCtx, retired };
}

const passRaw = JSON.stringify({
  success: true,
  summary: "all checks green",
  html_path: "index.html"
});
const failRaw = JSON.stringify({
  success: false,
  error: "Failed to load resource: 401",
  html_path: "index.html"
});

describe("applyBrowserVerifyRecoveryEffects", () => {
  it("retires verify_thrash when a later verify passes", async () => {
    const { ctx, loopCtx, retired } = makeCtx([
      { name: "workspace_browser_verify", id: "r1", content: passRaw }
    ]);
    expect(
      loopCtx.armRecoveryMode(
        buildVerifyThrashRecoveryMode({ ladderSatisfied: false, htmlPath: "index.html" })
      ).outcome
    ).toBe("armed");
    expect(loopCtx.activeRecoveryMode?.kind).toBe("verify_thrash");

    await applyBrowserVerifyRecoveryEffects(ctx);

    expect(loopCtx.activeRecoveryMode).toBeNull();
    expect(retired).toContain("verify-thrash");
  });

  it("keeps the mode armed while verifies keep failing", async () => {
    const { ctx, loopCtx, retired } = makeCtx([
      { name: "workspace_browser_verify", id: "r1", content: failRaw }
    ]);
    expect(
      loopCtx.armRecoveryMode(
        buildVerifyThrashRecoveryMode({ ladderSatisfied: false, htmlPath: "index.html" })
      ).outcome
    ).toBe("armed");

    await applyBrowserVerifyRecoveryEffects(ctx);

    expect(loopCtx.activeRecoveryMode?.kind).toBe("verify_thrash");
    expect(retired).not.toContain("verify-thrash");
  });

  it("keeps the mode armed when a different page passes", async () => {
    const { ctx, loopCtx, retired } = makeCtx([
      {
        name: "workspace_browser_verify",
        id: "r1",
        content: JSON.stringify({ success: true, summary: "green", html_path: "about.html" })
      }
    ]);
    expect(
      loopCtx.armRecoveryMode(
        buildVerifyThrashRecoveryMode({ ladderSatisfied: false, htmlPath: "index.html" })
      ).outcome
    ).toBe("armed");

    await applyBrowserVerifyRecoveryEffects(ctx);

    expect(loopCtx.activeRecoveryMode?.kind).toBe("verify_thrash");
    expect(retired).not.toContain("verify-thrash");
  });

  it.each(["./index.html", "/ws/index.html"])(
    "retires the mode when the same page passes spelled %s",
    async (htmlPath) => {
      const { ctx, loopCtx, retired } = makeCtx([
        {
          name: "workspace_browser_verify",
          id: "r1",
          content: JSON.stringify({ success: true, summary: "green", html_path: htmlPath })
        }
      ]);
      expect(
        loopCtx.armRecoveryMode(
          buildVerifyThrashRecoveryMode({ ladderSatisfied: false, htmlPath: "index.html" })
        ).outcome
      ).toBe("armed");

      await applyBrowserVerifyRecoveryEffects(ctx);

      expect(loopCtx.activeRecoveryMode).toBeNull();
      expect(retired).toContain("verify-thrash");
    }
  );

  it("matches a URL-target contract only against a URL-target pass", async () => {
    const urlPass = JSON.stringify({ success: true, summary: "green" });
    const pagePass = JSON.stringify({ success: true, summary: "green", html_path: "index.html" });
    const armed = () => buildVerifyThrashRecoveryMode({ ladderSatisfied: false });

    const onPage = makeCtx([{ name: "workspace_browser_verify", id: "r1", content: pagePass }]);
    expect(onPage.loopCtx.armRecoveryMode(armed()).outcome).toBe("armed");
    await applyBrowserVerifyRecoveryEffects(onPage.ctx);
    expect(onPage.loopCtx.activeRecoveryMode?.kind).toBe("verify_thrash");

    const onUrl = makeCtx([{ name: "workspace_browser_verify", id: "r2", content: urlPass }]);
    expect(onUrl.loopCtx.armRecoveryMode(armed()).outcome).toBe("armed");
    await applyBrowserVerifyRecoveryEffects(onUrl.ctx);
    expect(onUrl.loopCtx.activeRecoveryMode).toBeNull();
  });

  it("leaves an unrelated standing contract alone on a pass", async () => {
    const { ctx, loopCtx, retired } = makeCtx([
      { name: "workspace_browser_verify", id: "r1", content: passRaw }
    ]);
    expect(loopCtx.armRecoveryMode(buildExploreRecoveryMode(6, "change")).outcome).toBe("armed");
    expect(loopCtx.activeRecoveryMode?.kind).toBe("explore_exhausted");

    await applyBrowserVerifyRecoveryEffects(ctx);

    expect(loopCtx.activeRecoveryMode?.kind).toBe("explore_exhausted");
    expect(retired).not.toContain("verify-thrash");
  });
});
