import { describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import { applyQaEvidenceAndShellEffects } from "./tool-call-post-effects-qa-evidence.js";
import { collectRecoveryObligationBlockers } from "../phases/finalize-turn-recovery-obligations.js";

vi.mock("../../project-map/index.js", () => ({
  markPathsAfterWrites: vi.fn(async () => undefined)
}));

const RED = JSON.stringify({ success: false, summary: "#total is null" });
const GREEN = JSON.stringify({ success: true, summary: "page ok" });

async function batch(loopCtx: LoopTurnContext, page: string, content: string): Promise<void> {
  await applyQaEvidenceAndShellEffects({
    loopCtx,
    workspaceRoot: await makeTempDir("mokun-failed-check-"),
    regularCalls: [
      {
        id: "1",
        type: "function",
        function: {
          name: "workspace_browser_verify",
          arguments: JSON.stringify({ html_path: page })
        }
      }
    ],
    results: [{ id: "1", name: "workspace_browser_verify", content }],
    sink: { addSystemMessage: () => undefined }
  } as unknown as PostEffectContext);
}

const open = (loopCtx: LoopTurnContext): string[] =>
  collectRecoveryObligationBlockers(
    loopCtx.qaGateState,
    loopCtx.evidenceLedger,
    loopCtx.files.writeEpoch()
  );

describe("a red check the model ran, read back from the ledger", () => {
  it("stays open per page until that page is checked green or the tree changes", async () => {
    const loopCtx = new LoopTurnContext();
    await batch(loopCtx, "a.html", RED);
    await batch(loopCtx, "b.html", GREEN);
    expect(open(loopCtx)).toHaveLength(1);
    await batch(loopCtx, "b.html", RED);
    expect(open(loopCtx)).toHaveLength(2);
    await batch(loopCtx, "a.html", GREEN);
    expect(open(loopCtx)).toHaveLength(1);
    loopCtx.files.noteFileWrite("b.html", "workspace_edit");
    expect(open(loopCtx)).toEqual([]);
  });
});
