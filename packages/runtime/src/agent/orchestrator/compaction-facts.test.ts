import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  buildCompactionFacts,
  formatEvidenceLines,
  recommitSubmitContextAfterCompaction,
  runPostCompactionStep,
  type PostCompactionLoopState
} from "./compaction-facts.js";
import { LoopBootstrapRecord } from "./loop-turn/loop-turn-bootstrap-record.js";
import { WorkplanRunState } from "./loop-turn/loop-turn-workplan-state.js";
import { LoopTurnFileLedger, recordLedgerFileWrite } from "./loop-turn/loop-turn-file-ledger.js";
import { EvidenceLedger } from "../evidence/evidence-ledger.js";
import { saveWorkplan } from "../workplan/store.js";
import type { WorkplanEpoch } from "../workplan/types.js";
import { WORKPLAN_LAYER_BLOCK_ID } from "./loop-turn/loop-turn-bootstrap-workplan.js";
import { REPO_CONTEXT_MAP_CONTROL_KEY } from "./loop-turn/loop-turn-repo-map.js";
import { CODE_LOCALIZATION_BLOCK_ID } from "../code-localization.js";

function epochWith(status: "pending" | "done"): WorkplanEpoch {
  return {
    id: "epoch-1",
    goal: "ship the parser",
    openedAt: "2026-10-02T00:00:00.000Z",
    updatedAt: "2026-10-02T00:00:00.000Z",
    status: "active",
    steps: [{ id: "parse", title: "Write the parser", requirements: [], status }],
    layout: [],
    conventions: []
  };
}

function historySink(initial: string[] = []) {
  const history = [...initial];
  const sink = {
    history,
    addSystemNoticeOnce(content: string) {
      if (history.includes(content)) return false;
      history.push(content);
      return true;
    },
    commitMemoryInjectionForSubmit: async () => sink.addSystemNoticeOnce("[MEMORY] prefs")
  };
  return sink;
}

function loopState(
  overrides: Partial<Omit<PostCompactionLoopState, "bootstrapRecord" | "plan" | "files">> & {
    activeWorkplanEpoch?: WorkplanEpoch | null;
    projectLayerBlocks?: readonly string[];
    projectLayerBlockIds?: readonly string[];
  } = {}
): PostCompactionLoopState & { files: LoopTurnFileLedger } {
  const {
    projectLayerBlocks = [],
    projectLayerBlockIds = [],
    activeWorkplanEpoch = null,
    ...rest
  } = overrides;
  const plan = new WorkplanRunState();
  plan.setEpoch(activeWorkplanEpoch);
  const bootstrapRecord = new LoopBootstrapRecord();
  bootstrapRecord.commitProjectLayer({
    text: "",
    blocks: projectLayerBlocks,
    blockIds: projectLayerBlockIds
  });
  return {
    files: new LoopTurnFileLedger(),
    evidenceLedger: new EvidenceLedger(),
    bootstrapRecord,
    plan,
    ...rest
  };
}

describe("compaction facts", () => {
  it("lists written files most recently written first", async () => {
    const ledger = new LoopTurnFileLedger();
    ledger.noteFileWrite("a.ts", "workspace_create");
    ledger.noteFileWrite("b.ts", "workspace_replace");
    ledger.noteFileWrite("a.ts", "workspace_replace");
    ledger.filesReadThisSession.add("read-only.ts");
    expect(ledger.recentlyTouchedPaths(5)).toEqual(["a.ts", "b.ts", "read-only.ts"]);
    const facts = await buildCompactionFacts({
      files: ledger,
      evidenceLedger: new EvidenceLedger()
    });
    expect(facts.changedFiles).toEqual(["a.ts", "b.ts"]);
  });

  it("keeps the newest outcome per check with failing test names", () => {
    const base = {
      checkVersion: "1",
      subject: [],
      identity: { subjectHashes: {}, checkArgsHash: "", epoch: "workspace" }
    };
    const lines = formatEvidenceLines([
      { ...base, id: "1", at: 1, checkId: "tests", outcome: "pass", summary: "old" },
      { ...base, id: "2", at: 2, checkId: "typecheck", outcome: "pass", summary: "clean" },
      {
        ...base,
        id: "3",
        at: 3,
        checkId: "tests",
        outcome: "fail",
        summary: "2 failing",
        failingTests: ["parser handles commas"]
      }
    ] as never);
    expect(lines).toEqual([
      "tests fail — 2 failing (failing: parser handles commas)",
      "typecheck pass — clean"
    ]);
  });

  it("returns nothing without an active run", async () => {
    expect(await buildCompactionFacts(undefined)).toEqual({ changedFiles: [], evidenceLines: [] });
  });

  it("shell-effect and sub-agent writes move to the front of the recency order", () => {
    const ledger = new LoopTurnFileLedger();
    ledger.noteFileWrite("a.ts", "workspace_create");
    ledger.noteFileWrite("b.ts", "workspace_create");
    recordLedgerFileWrite(ledger, "a.ts", "subagent");
    expect(ledger.recentlyTouchedPaths(5)).toEqual(["a.ts", "b.ts"]);
    expect(ledger.fileWriteGenerations.get("a.ts")).toBe(2);
  });

  it("passes the LIVE workplan (store state) as the bridge excerpt", async () => {
    const root = await makeTempDir("mokun-compaction-facts-");
    const scope = { workspaceRoot: root, sessionId: "s1" };
    await saveWorkplan(scope, {
      schemaVersion: 2,
      activeEpochId: "epoch-1",
      epochs: [epochWith("done")]
    });
    const facts = await buildCompactionFacts(
      loopState({
        activeWorkplanEpoch: epochWith("pending"),
        workplanScope: scope,
        projectLayerBlockIds: [WORKPLAN_LAYER_BLOCK_ID]
      })
    );
    expect(facts.workplanExcerpt).toContain("Write the parser [done]");
    expect(facts.workplanSteps).toEqual([
      { id: "parse", title: "Write the parser", status: "done" }
    ]);
  });

  it("does not invent a workplan excerpt for a submit that carries none", async () => {
    const root = await makeTempDir("mokun-compaction-facts-");
    const facts = await buildCompactionFacts(
      loopState({
        activeWorkplanEpoch: epochWith("pending"),
        workplanScope: { workspaceRoot: root, sessionId: "s1" }
      })
    );
    expect(facts.workplanExcerpt).toBeUndefined();
    expect(facts.workplanSteps).toBeUndefined();
  });

  it("re-appends submit context blocks that compaction removed, once", async () => {
    const sink = historySink(["[REPO MAP] kept"]);
    const loopCtx = loopState({ projectLayerBlocks: ["[REPO MAP] kept", "[CONTRACTS] lost"] });
    await recommitSubmitContextAfterCompaction(loopCtx, sink);
    await recommitSubmitContextAfterCompaction(loopCtx, sink);
    expect(sink.history).toEqual(["[REPO MAP] kept", "[CONTRACTS] lost", "[MEMORY] prefs"]);
  });

  it("re-commits the workplan from live state, not the stale submit-start render", async () => {
    const root = await makeTempDir("mokun-compaction-facts-");
    const scope = { workspaceRoot: root, sessionId: "s1" };
    await saveWorkplan(scope, {
      schemaVersion: 2,
      activeEpochId: "epoch-1",
      epochs: [epochWith("done")]
    });
    const sink = historySink();
    await recommitSubmitContextAfterCompaction(
      loopState({
        projectLayerBlocks: ["[WORKPLAN — HOST NORMALIZED]\nstale: Write the parser [pending]"],
        projectLayerBlockIds: [WORKPLAN_LAYER_BLOCK_ID],
        activeWorkplanEpoch: epochWith("pending"),
        workplanScope: scope
      }),
      sink
    );
    const workplan = sink.history.find((b) => b.startsWith("[WORKPLAN"));
    expect(workplan).toContain("Write the parser [done]");
    expect(sink.history.join("\n")).not.toContain("stale:");
  });

  it("re-commits the bootstrap repo map and drops stale localization after writes", async () => {
    const sink = historySink();
    const loopCtx = loopState({
      projectLayerBlocks: ["## LIKELY RELEVANT CODE", "[REPO MAP] bootstrap"],
      projectLayerBlockIds: [CODE_LOCALIZATION_BLOCK_ID, REPO_CONTEXT_MAP_CONTROL_KEY]
    });
    loopCtx.files.noteFileWrite("src/a.ts", "workspace_replace");
    await recommitSubmitContextAfterCompaction(loopCtx, sink);
    expect(sink.history).toEqual(["[REPO MAP] bootstrap", "[MEMORY] prefs"]);
  });

  it("post-compaction step re-hydrates recent files but never system-block or deleted paths", async () => {
    const root = await makeTempDir("mokun-compaction-step-");
    for (const file of ["AGENTS.md", "src/a.ts"]) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), `// ${file}\n`, "utf8");
    }
    const loopCtx = loopState({ projectLayerBlocks: ["[CONTRACTS] c"] });
    loopCtx.files.noteFileWrite("src/a.ts", "workspace_replace");
    loopCtx.files.noteFileWrite("src/gone.ts", "shell_exec");
    loopCtx.files.filesReadThisSession.add("AGENTS.md");
    const sink = historySink();
    await runPostCompactionStep({ loopCtx, history: sink, workspaceRoot: root, taskId: "t1" });
    expect(sink.history.slice(0, 2)).toEqual(["[CONTRACTS] c", "[MEMORY] prefs"]);
    const rehydration = sink.history[2] ?? "";
    expect(rehydration).toContain("=== src/a.ts");
    expect(rehydration).not.toContain("AGENTS.md");
    expect(rehydration).not.toContain("gone.ts");
  });
});
