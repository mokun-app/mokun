import { describe, expect, it, vi } from "vitest";

import { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import { buildDiscoveryCraftRecoveryMode } from "./discovery-craft-policy.js";
import {
  clearHighRungRecoveryEpisode,
  markHighRungRecoveryArmed,
  maybeApplyHighRungAutoLocate
} from "./discovery-auto-locate.js";

describe("discovery-auto-locate", () => {
  it("marks an armed episode so the next assemble can search once, without forcing a call", () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.explore.markHighRungAutoLocateDone();
    markHighRungRecoveryArmed(loopCtx);
    expect(loopCtx.explore.highRungAutoLocateDone).toBe(false);
    expect(loopCtx.steering.forceToolChoiceRequiredNextTurn).toBe(false);
  });

  it("injects candidates, clears high-rung recovery, and leaves tool_choice alone", async () => {
    const loopCtx = new LoopTurnContext({
      userMessage: "Where is the retry budget enforced in the session middleware?"
    });
    expect(loopCtx.armRecoveryMode(buildDiscoveryCraftRecoveryMode("retry budget")).outcome).toBe(
      "armed"
    );
    markHighRungRecoveryArmed(loopCtx);

    const injected: Array<{ key: string; text: string }> = [];
    const result = await maybeApplyHighRungAutoLocate({
      loopCtx,
      workspaceRoot: "/tmp/proj",
      search: async () => [
        {
          path: "/tmp/proj/src/lib/session.ts",
          title: "retryBudget",
          text: "export function retryBudget() {}"
        }
      ],
      inject: (key, text) => injected.push({ key, text })
    });

    expect(result.attempted).toBe(true);
    expect(result.cleared).toBe(true);
    expect(result.hitCount).toBe(1);
    expect(loopCtx.activeRecoveryMode).toBeNull();
    expect(loopCtx.explore.localizedPaths).toContain("src/lib/session.ts");
    expect(injected[0]?.text).toContain("HIGH-RUNG AUTO-LOCATE");
    expect(injected[0]?.text).toContain("src/lib/session.ts");
    expect(loopCtx.steering.forceToolChoiceRequiredNextTurn).toBe(false);
  });

  it("offers no licence or data file as a code candidate", async () => {
    const loopCtx = new LoopTurnContext({
      userMessage: "Add an LRUNS command that reports runs of equal list elements"
    });
    expect(loopCtx.armRecoveryMode(buildDiscoveryCraftRecoveryMode("list runs")).outcome).toBe(
      "armed"
    );
    markHighRungRecoveryArmed(loopCtx);

    const injected: Array<{ key: string; text: string }> = [];
    const result = await maybeApplyHighRungAutoLocate({
      loopCtx,
      workspaceRoot: "/tmp/proj",
      search: async () => [
        { path: "/tmp/proj/LICENSE.txt", title: "LICENSE", text: "Permission is granted" },
        {
          path: "/tmp/proj/src/t_list.c",
          title: "lrangeCommand",
          text: "void lrangeCommand(client *c) {}"
        }
      ],
      inject: (key, text) => injected.push({ key, text })
    });

    expect(result.hitCount).toBe(1);
    expect(loopCtx.explore.localizedPaths).toEqual(["src/t_list.c"]);
    expect(injected[0]?.text).not.toContain("LICENSE");
  });

  it("keeps recovery when search returns nothing", async () => {
    const loopCtx = new LoopTurnContext({
      userMessage: "Where is the retry budget enforced in the session middleware?"
    });
    expect(loopCtx.armRecoveryMode(buildDiscoveryCraftRecoveryMode("retry budget")).outcome).toBe(
      "armed"
    );
    markHighRungRecoveryArmed(loopCtx);

    const result = await maybeApplyHighRungAutoLocate({
      loopCtx,
      workspaceRoot: "/tmp/proj",
      search: async () => [],
      inject: vi.fn()
    });

    expect(result.cleared).toBe(false);
    expect(loopCtx.steering.forceToolChoiceRequiredNextTurn).toBe(false);
    expect(loopCtx.activeRecoveryMode?.requiredNextAction).toBe("use_high_rung_discovery");
  });

  it("runs at most once per episode", async () => {
    const loopCtx = new LoopTurnContext({
      userMessage: "Where is the retry budget enforced in the session middleware?"
    });
    expect(loopCtx.armRecoveryMode(buildDiscoveryCraftRecoveryMode("x")).outcome).toBe("armed");
    markHighRungRecoveryArmed(loopCtx);

    const search = vi.fn(async () => []);
    await maybeApplyHighRungAutoLocate({
      loopCtx,
      workspaceRoot: "/tmp",
      search,
      inject: vi.fn()
    });
    await maybeApplyHighRungAutoLocate({
      loopCtx,
      workspaceRoot: "/tmp",
      search,
      inject: vi.fn()
    });
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("clearHighRungRecoveryEpisode drops the locate gate", () => {
    const loopCtx = new LoopTurnContext();
    expect(loopCtx.armRecoveryMode(buildDiscoveryCraftRecoveryMode("x")).outcome).toBe("armed");
    clearHighRungRecoveryEpisode(loopCtx);
    expect(loopCtx.activeRecoveryMode).toBeNull();
  });
});
