import { describe, expect, it } from "vitest";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { LoopTurnContext } from "./loop-turn-context.js";
import { recommitSubmitContextAfterCompaction } from "./compaction-facts.js";
import { buildDiscoveryCraftRecoveryMode } from "./discovery-craft-policy.js";
import {
  defaultTaskHarnessContext,
  resolveLiveProviderContext
} from "../greenfield-task-detection.js";
import { updateActiveEpochSliceState } from "../workplan/tool.js";
import { RECOVERY_MODE_CLASSIFICATION } from "../harness-strictness.js";
import {
  buildExploreRecoveryMode,
  buildModifiedReadRecoveryMode,
  buildVerificationBlockedRecoveryMode,
  type RecoveryModeKind,
  type RecoveryModeState
} from "./recovery-mode.js";
import type { ServingClass } from "../task-harness-types.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("LoopTurnContext response mode", () => {
  it("does not inject code harness messages in chat mode", async () => {
    const workspaceRoot = await makeTempDir("mokun-loop-chat-");
    const messages: string[] = [];

    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "chat",
      getHistory: () => [{ role: "user", content: "build a todo app from scratch" }],
      addSystemMessage: (content) => messages.push(content)
    });

    expect(ctx.responseMode).toBe("chat");
    expect(messages).toEqual([]);
    expect(ctx.scaffold.greenfieldMode).toBe(false);
    expect(ctx.plan.slicePlanState).toBeNull();
    expect(ctx.taskHarness.actClass).toBe("greenfield_build");
  });

  it("appends the working folder's matching files to a chat request, once, and none without a folder", async () => {
    const workspaceRoot = await makeTempDir("mokun-loop-folder-");
    const folder = path.join(workspaceRoot, "Projekt");
    const search = async () => [
      {
        path: path.join(folder, "Notizen/Vergaberegeln.md"),
        title: "Vergaberegeln",
        chunkIndex: 0,
        score: 1,
        text: "Es zählen nur gültige Angebote."
      }
    ];
    const run = async (workingFolder: string | null) => {
      const messages: string[] = [];
      await LoopTurnContext.bootstrap({
        workspaceRoot,
        responseMode: "chat",
        getHistory: () => [{ role: "user", content: "Leg eine Tabelle pro gültigem Angebot an." }],
        addSystemMessage: (content) => messages.push(content),
        searchProjectKnowledge: search,
        workingFolder,
        offeredToolNames: new Set(["search_project_knowledge"])
      });
      return messages;
    };
    const withFolder = await run(folder);
    expect(withFolder).toHaveLength(1);
    expect(withFolder[0]).toContain(
      '- "Notizen/Vergaberegeln.md" — Es zählen nur gültige Angebote.'
    );
    expect(await run(null)).toEqual([]);
  });

  it("records a chat submit's context blocks so a compaction re-seats them", async () => {
    const workspaceRoot = await makeTempDir("mokun-loop-folder-record-");
    const folder = path.join(workspaceRoot, "Projekt");
    const messages: string[] = [];
    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "chat",
      getHistory: () => [{ role: "user", content: "Leg eine Tabelle pro gültigem Angebot an." }],
      addSystemMessage: (content) => messages.push(content),
      searchProjectKnowledge: async () => [
        {
          path: path.join(folder, "Notizen/Vergaberegeln.md"),
          title: "Vergaberegeln",
          chunkIndex: 0,
          score: 1,
          text: "Es zählen nur gültige Angebote."
        }
      ],
      workingFolder: folder,
      offeredToolNames: new Set(["search_project_knowledge"])
    });

    expect(messages).toHaveLength(1);
    expect(ctx.bootstrapRecord.projectLayerBlocks).toEqual(messages);
    const reseated: string[] = [];
    await recommitSubmitContextAfterCompaction(ctx, {
      addSystemNoticeOnce: (content: string) => {
        reseated.push(content);
        return true;
      },
      commitMemoryInjectionForSubmit: async () => false
    });
    expect(reseated).toEqual(messages);
  });

  it("seeds attachment evidence before chat bootstrap returns", async () => {
    const workspaceRoot = await makeTempDir("mokun-loop-attachment-");
    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "chat",
      getHistory: () => [{ role: "user", content: "analyze the attachment" }],
      addSystemMessage: () => undefined,
      attachmentEvidenceTargets: [
        {
          path: "uploads/current/sales.csv",
          filename: "sales.csv",
          kind: "document",
          analysisReady: true
        }
      ]
    });

    expect(ctx.attachmentEvidencePaths).toEqual(["uploads/current/sales.csv"]);
    expect(ctx.attachmentAnalysisPaths).toEqual(["uploads/current/sales.csv"]);
  });
  it("keeps every canonical attachment target when the bounded directive omits display rows", async () => {
    const workspaceRoot = await makeTempDir("mokun-loop-attachments-");
    const targets = Array.from({ length: 40 }, (_, index) => ({
      id: `attachment-${index}`,
      path: `uploads/current/${index}.csv`,
      filename: `${index}.csv`,
      kind: "document" as const,
      analysisReady: true
    }));
    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "chat",
      getHistory: () => [{ role: "user", content: "analyze all attached files" }],
      addSystemMessage: () => undefined,
      attachmentEvidenceTargets: targets
    });

    expect(ctx.attachmentEvidenceTargets).toHaveLength(40);
    expect(ctx.attachmentAnalysisPaths).toHaveLength(40);
    expect(ctx.attachmentEvidenceTargets.at(-1)?.id).toBe("attachment-39");
  });
  it("treats single-file wording like any other empty-folder build, in any language", async () => {
    const boot = async (content: string) => {
      const messages: string[] = [];
      const ctx = await LoopTurnContext.bootstrap({
        workspaceRoot: await makeTempDir("mokun-loop-single-html-"),
        responseMode: "code",
        getHistory: () => [{ role: "user", content }],
        addSystemMessage: (message) => messages.push(message)
      });
      return { ctx, text: messages.join("\n") };
    };
    const english = await boot(
      "Build a 3D arena game as a SINGLE self-contained .html file. No build step. It must run by opening it directly in a browser."
    );
    const japanese = await boot(
      "3Dアリーナゲームを、ビルド不要の単一のHTMLファイルとして作って。ブラウザで直接開いて動くこと。"
    );
    for (const run of [english, japanese]) {
      expect(run.ctx.taskHarness.actClass).toBe("greenfield_build");
      expect(run.text).not.toContain("SINGLE-FILE HTML CONTRACT");
    }
    expect(english.ctx.scaffold.greenfieldMode).toBe(japanese.ctx.scaffold.greenfieldMode);
    expect(english.ctx.taskHarness.greenfield).toBe(japanese.ctx.taskHarness.greenfield);
  });

  it("keeps final QA gates off for routine chat artifact writes", () => {
    const ctx = new LoopTurnContext({ responseMode: "chat" });
    ctx.filesModifiedThisSession.set("artifacts/notes/report.md", "workspace_create");

    expect(ctx.shouldEnforceFinalQaGate()).toBe(false);
  });

  it("keeps chat off the magnitude tier — open recoveries belong to the obligation gate", () => {
    const ctx = new LoopTurnContext({ responseMode: "chat" });
    ctx.qaGateState.skillBuildRecoveryOpen = true;

    // `runRecoveryObligationGate` (finalize-turn-recovery-obligations.ts) owns it.
    expect(ctx.shouldEnforceFinalQaGate()).toBe(false);
  });

  it("keeps final QA gates on for code mode writes", () => {
    const ctx = new LoopTurnContext({ responseMode: "code" });
    ctx.filesModifiedThisSession.set("src/index.ts", "workspace_create");

    expect(ctx.shouldEnforceFinalQaGate()).toBe(true);
  });

  it("keeps leftover localhost from demoting a hosted registry session on the submit snapshot", async () => {
    const workspaceRoot = await makeTempDir("mokun-loop-hosted-leftover-");
    const live = resolveLiveProviderContext({
      endpointUrl: "http://localhost:1234/v1",
      settingsBaseUrl: "https://openrouter.ai/api/v1",
      gatewayIdentity: "openai-compatible",
      settingsProvider: "openrouter"
    });

    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "code",
      getHistory: () => [{ role: "user", content: "build a 3d simulation of the solar system" }],
      addSystemMessage: () => undefined,
      ...(live.providerUrl ? { providerUrl: live.providerUrl } : {}),
      ...(live.provider ? { provider: live.provider } : {}),
      reliabilityTier: "fragile"
    });

    expect(ctx.taskHarness.servingClass).toBe("hosted");
  });
});

describe("LoopTurnContext slice persistence across continue", () => {
  it("does not invent a slice plan from largeTask classification", async () => {
    const workspaceRoot = await makeTempDir("mokun-slice-persist-");
    const startMessage =
      "Build a full-stack CMS with an implementation plan, milestones, and vertical slices for auth, content, and admin.";

    const first = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "code",
      getHistory: () => [{ role: "user", content: startMessage }],
      addSystemMessage: () => undefined
    });
    expect(first.plan.slicePlanState).toBeNull();
  });

  it("reuses workplan-authored slice ids on a later submit instead of regenerating", async () => {
    const workspaceRoot = await makeTempDir("mokun-slice-persist-");
    const startMessage =
      "Build a full-stack CMS with an implementation plan, milestones, and vertical slices for auth, content, and admin.";
    const authored = {
      slices: [
        {
          id: "auth",
          title: "Auth",
          allowedPatterns: ["src/auth/**"],
          acceptanceChecks: ["auth works"]
        },
        {
          id: "content",
          title: "Content",
          allowedPatterns: ["src/content/**"],
          acceptanceChecks: ["content works"]
        }
      ],
      activeIndex: 0
    };
    await updateActiveEpochSliceState({ workspaceRoot: workspaceRoot, sessionId: "" }, authored);

    const continued = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "code",
      getHistory: () => [
        { role: "user", content: startMessage },
        { role: "assistant", content: "Working on the first slice." },
        { role: "user", content: "mach weiter — finish the remaining milestones in the roadmap" }
      ],
      addSystemMessage: () => undefined
      // Production default: the authored slices live on the active epoch and
      // continue by structure — "milestones" / "roadmap" are not read.
    });

    expect(continued.plan.slicePlanState?.slices.map((s) => s.id)).toEqual(["auth", "content"]);
    expect(continued.plan.slicePlanState?.activeIndex).toBe(0);
  });

  it("does not author a slice plan for brownfield polish on an existing tree", async () => {
    const workspaceRoot = await makeTempDir("mokun-loop-omnitool-");
    await mkdir(path.join(workspaceRoot, "js"), { recursive: true });
    await writeFile(path.join(workspaceRoot, "js/app.js"), "export {}\n", "utf8");
    await writeFile(path.join(workspaceRoot, "js/deep-clone.js"), "export {}\n", "utf8");
    await writeFile(path.join(workspaceRoot, "server.js"), "export {}\n", "utf8");

    const messages: string[] = [];
    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "code",
      getHistory: () => [
        {
          role: "user",
          content:
            "please use the impeccable skill to refine and fix and enhance the design with an implementation plan and milestones"
        }
      ],
      addSystemMessage: (content) => messages.push(content)
    });

    expect(ctx.taskHarness.occupancy).toBe("existing");
    expect(ctx.taskHarness.actClass).toBe("bounded_act");
    expect(ctx.taskHarness.greenfield).toBe(false);
    expect(ctx.plan.slicePlanState).toBeNull();
    expect(ctx.scaffold.greenfieldMode).toBe(false);
    expect(ctx.activeRecoveryMode?.requiredNextAction).not.toBe("verify_before_edit");
    expect(ctx.activeRecoveryMode?.kind).not.toBe("greenfield_bootstrap");
    expect(messages.join("\n")).not.toContain("foundation & core wiring");
    expect(messages.join("\n")).not.toContain("SLICE PLAN");
    expect(messages.join("\n")).not.toContain("verify_before_edit");
    expect(messages.join("\n")).not.toContain("GREENFIELD STACK BOOTSTRAP");
  });
});

describe("LoopTurnContext greenfield bootstrap arming", () => {
  it("offers the catalog stack-free on an empty folder without a bootstrap mandate", async () => {
    const workspaceRoot = await makeTempDir("mokun-loop-dashboard-");
    const messages: string[] = [];
    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "code",
      getHistory: () => [{ role: "user", content: "build a dashboard app from scratch" }],
      addSystemMessage: (content) => messages.push(content)
    });

    expect(ctx.taskHarness.greenfield).toBe(true);
    expect(ctx.taskHarness.actClass).toBe("greenfield_build");
    expect(ctx.scaffold.greenfieldMode).toBe(true);
    // Occupancy alone is not evidence: no RecoveryMode mandate at submit start.
    expect(ctx.activeRecoveryMode?.kind).not.toBe("greenfield_bootstrap");
    expect(messages.join("\n")).toContain("workspace_bootstrap_stack");
  });

  it("never names a stack derived from user text (the harness does not choose the product)", async () => {
    for (const content of [
      "build a desktop timer app with a database",
      "build a Next.js app with prisma and postgres",
      "write a bash script that renames files"
    ]) {
      const workspaceRoot = await makeTempDir("mokun-loop-no-stack-");
      const messages: string[] = [];
      const ctx = await LoopTurnContext.bootstrap({
        workspaceRoot,
        responseMode: "code",
        getHistory: () => [{ role: "user", content }],
        addSystemMessage: (message) => messages.push(message)
      });
      const text = messages.join("\n");
      expect(text, content).not.toMatch(/Suggested stack/i);
      expect(text, content).not.toMatch(/next-fullstack|next-prisma|vite-react|vanilla-web/);
      expect(ctx.activeRecoveryMode?.subjectPaths ?? [], content).not.toContainEqual(
        expect.stringMatching(/^stack:/)
      );
    }
  });
});

describe("LoopTurnContext context-removal reset (H1)", () => {
  it("clears every counter that punishes the re-read compaction demands", () => {
    const ctx = new LoopTurnContext();
    ctx.explore.setTurns(6);
    ctx.explore.steerLatches.add("thinking_demote");
    ctx.modifiedPathReadCounts.set("src/a.ts", 4);

    ctx.noteContextRemoved();

    expect(ctx.explore.turns).toBe(0);
    expect(ctx.explore.steerLatches.size).toBe(0);
    expect(ctx.modifiedPathReadCounts.size).toBe(0);
  });

  it("promotes already-touched paths to localized so the exit lane admits a re-read", () => {
    const ctx = new LoopTurnContext();
    ctx.explore.setLocalizedPaths(["src/known.ts"]);
    ctx.filesReadThisSession.add("src/read.ts");
    ctx.filesModifiedThisSession.set("src/written.ts", "workspace_create");

    ctx.noteContextRemoved();

    expect(ctx.explore.localizedPaths).toEqual(
      expect.arrayContaining(["src/known.ts", "src/read.ts", "src/written.ts"])
    );
  });

  it("releases an armed high-rung episode — the read is the only way back", () => {
    const ctx = new LoopTurnContext();
    expect(
      ctx.armRecoveryMode(
        buildDiscoveryCraftRecoveryMode("src/app.ts", ["search_project_knowledge"])
      ).outcome
    ).toBe("armed");
    ctx.explore.markHighRungAutoLocateDone();

    ctx.noteContextRemoved();

    expect(ctx.activeRecoveryMode).toBeNull();
    expect(ctx.explore.highRungAutoLocateDone).toBe(false);
  });
});

describe("LoopTurnContext.armRecoveryMode", () => {
  const servingClasses = ["local_fragile", "local_capable", "hosted"] as const;
  const kinds = Object.keys(RECOVERY_MODE_CLASSIFICATION) as RecoveryModeKind[];

  function stubMode(kind: RecoveryModeKind): RecoveryModeState {
    return {
      kind,
      summary: kind === "open_work" ? "(1 remaining item" : kind,
      requiredNextAction: "write_known_path",
      exitCondition: "done",
      evidenceScope: `${kind} evidence`,
      ...(RECOVERY_MODE_CLASSIFICATION[kind].strictnessClass === "evidence_gated"
        ? { subjectPaths: ["evidence-subject"] }
        : {})
    };
  }

  function expectedOutcome(
    kind: RecoveryModeKind,
    servingClass: ServingClass,
    evidenceLive: boolean
  ) {
    const row = RECOVERY_MODE_CLASSIFICATION[kind];
    if (servingClass !== "local_fragile" && !row.armsOnCapable) return "steered";
    if (row.strictnessClass === "evidence_gated" && !evidenceLive) return "skipped";
    return "armed";
  }

  it("covers every kind × serving class through the owner API", () => {
    expect(kinds).toHaveLength(18);
    for (const kind of kinds) {
      for (const servingClass of servingClasses) {
        const ctx = new LoopTurnContext({
          taskHarness: { ...defaultTaskHarnessContext(), servingClass }
        });
        const evidenceLive = kind !== "greenfield_bootstrap";
        const result = ctx.armRecoveryMode(stubMode(kind));
        expect(result.outcome, `${kind} ${servingClass}`).toBe(
          expectedOutcome(kind, servingClass, evidenceLive)
        );
        if (result.outcome === "armed") {
          expect(ctx.activeRecoveryMode?.kind).toBe(kind);
        } else {
          expect(ctx.activeRecoveryMode).toBeNull();
        }
      }
    }
  });

  it("pins armsOnCapable false kinds as steered on capable/hosted", () => {
    for (const kind of ["precision_edit", "write_recovery", "text_only_plan"] as const) {
      for (const servingClass of ["local_capable", "hosted"] as const) {
        const ctx = new LoopTurnContext({
          taskHarness: { ...defaultTaskHarnessContext(), servingClass }
        });
        const result = ctx.armRecoveryMode(stubMode(kind));
        expect(result.outcome).toBe("steered");
        expect(result.reason).toBe("armsOnCapable_false");
        expect(ctx.activeRecoveryMode).toBeNull();
      }
    }
  });

  it("skips greenfield_bootstrap without evidence and arms when live", () => {
    const skipped = new LoopTurnContext();
    expect(skipped.armRecoveryMode(stubMode("greenfield_bootstrap")).outcome).toBe("skipped");

    const armed = new LoopTurnContext({
      taskHarness: { ...defaultTaskHarnessContext(), occupancy: "empty" }
    });
    armed.scaffold.seed({
      stackBootstrapped: false,
      scaffoldEstablished: false,
      greenfieldMode: true
    });
    expect(armed.armRecoveryMode(stubMode("greenfield_bootstrap")).outcome).toBe("armed");
    expect(armed.activeRecoveryMode?.kind).toBe("greenfield_bootstrap");
  });

  it("does not replace verification_blocked with modified_read on the same path", () => {
    const ctx = new LoopTurnContext();
    const open = buildVerificationBlockedRecoveryMode("check failed", {
      subjectPaths: ["index.html"]
    });
    expect(ctx.armRecoveryMode(open).outcome).toBe("armed");
    const displaced = ctx.armRecoveryMode(buildModifiedReadRecoveryMode(["index.html"], "replace"));
    expect(displaced.outcome).toBe("skipped");
    expect(displaced.reason).toBe("verification_blocked_owns_subject");
    expect(ctx.activeRecoveryMode?.kind).toBe("verification_blocked");

    const other = ctx.armRecoveryMode(buildModifiedReadRecoveryMode(["other.ts"], "replace"));
    expect(other.outcome).toBe("skipped");
    expect(ctx.activeRecoveryMode?.kind).toBe("verification_blocked");
  });

  it("does not replace verification_blocked with a Done or write stall", () => {
    const ctx = new LoopTurnContext();
    expect(
      ctx.armRecoveryMode(
        buildVerificationBlockedRecoveryMode("check failed", { subjectPaths: ["index.html"] })
      ).outcome
    ).toBe("armed");
    const done = ctx.armRecoveryMode({
      kind: "explore_exhausted",
      summary: "stall",
      requiredNextAction: "finish_with_done",
      exitCondition: "done",
      evidenceScope: "stall"
    });
    expect(done.outcome).toBe("skipped");
    expect(ctx.activeRecoveryMode?.kind).toBe("verification_blocked");
  });

  it("does not replace an open write recovery with an explore stall", () => {
    const ctx = new LoopTurnContext();
    expect(
      ctx.armRecoveryMode({
        kind: "write_recovery",
        summary: "finish the write",
        requiredNextAction: "complete_write_recovery",
        exitCondition: "the interrupted write is finished",
        evidenceScope: "write"
      }).outcome
    ).toBe("armed");
    const stalled = ctx.armRecoveryMode(buildExploreRecoveryMode(6, "change"));
    expect(stalled.outcome).toBe("skipped");
    expect(stalled.reason).toBe("active_contract_stands");
    expect(ctx.activeRecoveryMode?.kind).toBe("write_recovery");
  });
});
