import { describe, expect, it } from "vitest";

import {
  buildFinalTurnGateContext,
  FINAL_TURN_GATES,
  FINAL_TURN_GATE_ORDER,
  type FinalTurnGateAction,
  type FinalTurnGateInput
} from "./final-turn-gates.js";
import { resolveEffectiveStrictness } from "../harness-strictness.js";
import { evidenceValues } from "../evidence/numeric-claims.js";

function input(overrides: Partial<FinalTurnGateInput> = {}): FinalTurnGateInput {
  const merged: Omit<FinalTurnGateInput, "webIntent"> = {
    responseMode: "code",
    trimmed: "All done. The file was created at artifacts/report.md.",
    reasoningContent: "",
    consecutiveText: 1,
    hasWebSearchTool: true,
    hasWebCollectTool: false,
    webResearchRanInHistory: false,
    preferredEditFormat: "replace",
    offeredToolNames: new Set([
      "workspace_create",
      "workspace_append",
      "workspace_replace",
      "workspace_read",
      "shell_exec",
      "web_search",
      "web_fetch"
    ]),
    ...overrides
  };
  return {
    ...merged,
    // The web view is the snapshot's (multilingual overlay); tests state it.
    webIntent: overrides.webIntent ?? "none"
  };
}

function runPipeline(
  i: FinalTurnGateInput
): { gateId: string; action: FinalTurnGateAction } | null {
  const ctx = buildFinalTurnGateContext(i);
  for (const gate of FINAL_TURN_GATES) {
    const skipped =
      resolveEffectiveStrictness({
        domain: "recovery",
        strictnessClass: gate.strictnessClass,
        servingClass: ctx.servingClass ?? "local_fragile",
        evidenceLive: true
      }) === "off";
    if (skipped) continue;
    const action = gate.evaluate(ctx);
    if (action) return { gateId: gate.id, action };
  }
  return null;
}

describe("final-turn gate pipeline", () => {
  it("keeps the golden decision order", () => {
    expect(FINAL_TURN_GATE_ORDER).toEqual([
      "background-shell-pending",
      "xml-remnant",
      "numeric-claims",
      "unsearched-file-claim",
      "text-only-no-action"
    ]);
  });

  describe("language gating", () => {
    it("does not misdeliver a French answer on a file path plus question mark", () => {
      const result = runPipeline(
        input({
          trimmed:
            "J'ai terminé la création du tableau de bord. Le fichier se trouve dans artifacts/dash.html. Autre chose?"
        })
      );
      expect(result).toBeNull();
    });

    it("recovers a French narrated plan exactly like its English twin", () => {
      for (const trimmed of [
        "Je vais maintenant créer les fichiers suivants:",
        "I will now create the following files:",
        "次のファイルを作成します："
      ]) {
        const result = runPipeline(input({ trimmed }));
        expect(result?.gateId, trimmed).toBe("text-only-no-action");
        expect(result?.action.kind, trimmed).toBe("recover_plan");
      }
    });

    it("keeps the length-based repeated-turn gate for Spanish text", () => {
      const result = runPipeline(
        input({
          consecutiveText: 2,
          trimmed:
            "Ahora voy a describir el plan completo para crear el archivo. ".repeat(6) +
            "Primero según el diseño, luego los estilos y también las pruebas."
        })
      );
      expect(result?.gateId).toBe("text-only-no-action");
    });

    it("keeps XML-remnant detection for a Japanese answer", () => {
      const result = runPipeline(
        input({
          trimmed:
            "ファイルを作成しました。<tool_call>workspace_read</tool_call> 次にテストを実行します。"
        })
      );
      expect(result?.gateId).toBe("xml-remnant");
    });

    it("still gates English answers that merely quote foreign words", () => {
      const result = runPipeline(
        input({ trimmed: 'The label says "créer maintenant". Let me now update the file:' })
      );
      expect(result?.gateId).toBe("text-only-no-action");
    });
  });

  it("has no tool-refresh gate: the chat builtin surface is fixed", () => {
    expect(FINAL_TURN_GATE_ORDER).not.toContain("missing-web-tool");
    const result = runPipeline(
      input({
        responseMode: "chat",
        trimmed: "I'll research the latest Next.js breaking changes now."
      })
    );
    expect(result?.action.kind).not.toBe("refresh_tools");
  });

  it("does not grow the code surface from narrated tool names (cold-pin)", () => {
    const base = input({
      trimmed: "I'll run workspace_verify_project next.",
      servingClass: "local_fragile"
    });
    expect(runPipeline(base)?.action.kind).not.toBe("refresh_tools");
    expect(FINAL_TURN_GATE_ORDER).not.toContain("narrated-missing-tool");
    expect(runPipeline({ ...base, servingClass: "hosted" })?.action.kind).not.toBe("refresh_tools");
  });

  it("xml-remnant fires in code mode below three consecutive text turns", () => {
    const withRemnant = input({ trimmed: "<tool_call>workspace_read</tool_call>" });
    const fired = runPipeline(withRemnant);
    expect(fired?.gateId).toBe("xml-remnant");
    expect(runPipeline({ ...withRemnant, consecutiveText: 3 })?.gateId).not.toBe("xml-remnant");
  });

  it("xml-remnant asks for a whole call without forbidding the call markup", () => {
    const fired = runPipeline(input({ trimmed: "<tool_call>workspace_read</tool_call>" }));
    const text = JSON.stringify(fired);
    expect(text).not.toMatch(/XML|registered tool mechanism/);
  });

  it("xml-remnant ignores tool-call markup quoted in fenced or inline code (both regimes)", () => {
    const documented = [
      "The parser now accepts Qwen-style calls. Example input:",
      "```xml",
      "<tool_call>",
      "<function=workspace_read>",
      "<parameter=path>src/a.ts</parameter>",
      "</function>",
      "</tool_call>",
      "```",
      "Inline `</function>` tags are normalized too. Done."
    ].join("\n");
    for (const servingClass of ["local_fragile", "hosted"] as const) {
      expect(runPipeline(input({ trimmed: documented, servingClass }))?.gateId).not.toBe(
        "xml-remnant"
      );
    }
    expect(buildFinalTurnGateContext(input({ trimmed: documented })).signals).toMatchObject({
      hasXmlToolCallRemnant: false
    });
  });

  it("does not re-classify raw user text as web research in code mode", () => {
    const ctx = buildFinalTurnGateContext(
      input({
        responseMode: "code",
        hasWebSearchTool: true,
        trimmed: "I'll research the latest React release and then update the file."
      })
    );
    expect(ctx.signals.hasWebResearchToolIntent).toBe(false);
    expect(ctx.signals.toolRecoveryMessage).not.toContain("said you would research");
  });

  it("treats a text turn after this request's tool results as a report, not a plan", () => {
    // n15 (2026-10-08): a German web lookup on the code surface (run goal
    // "change") was recovered three times after search + fetch had answered
    // it; a German folder question was recovered as "no web tool called"
    // after nine local reads.
    const lookup = buildFinalTurnGateContext(
      input({
        servingClass: "local_fragile",
        runGoal: "change",
        toolsRanThisRequest: true,
        trimmed: "Die aktuelle stabile Version ist 4.2.1 (Quelle: aurorawidget.io)."
      })
    );
    expect(lookup.signals.unexecutedImplementation).toBe(false);
    expect(lookup.signals.shouldRecoverTextOnlyToolPlan).toBe(false);
    const folder = buildFinalTurnGateContext(
      input({
        servingClass: "local_fragile",
        responseMode: "chat",
        webIntent: "research",
        toolsRanThisRequest: true,
        trimmed: "Laut Vertrag.docx läuft der Vertrag bis 31.12.2027."
      })
    );
    expect(folder.signals.hasWebResearchToolIntent).toBe(false);
    // Without any tool this request, the routes still steer once.
    expect(
      buildFinalTurnGateContext(
        input({
          servingClass: "local_fragile",
          runGoal: "change",
          trimmed: "Ich passe die Datei an."
        })
      ).signals.unexecutedImplementation
    ).toBe(true);
  });

  it("delivers a completed answer that asks for feedback (no gate fires)", () => {
    const result = runPipeline(
      input({
        trimmed: "The dashboard is created and saved under artifacts/dash.html. Want any tweaks?"
      })
    );
    expect(result).toBeNull();
  });

  it("delivers a finished fix whatever its words — writes landed (n13 dev traces)", () => {
    for (const trimmed of [
      "Fixed the typo in `main.js:1` — changed `./utilz.js` to `./utils.js`. Running `node main.js` now prints **OK**.",
      'Fix aplicado: en `main.js:1` se cambió `require("./utilz.js")` por `require("./utils.js")`. Ejecutar `node main.js` imprime **OK**.'
    ]) {
      const result = runPipeline(
        input({ trimmed, runGoal: "change", workspaceWritesLanded: true })
      );
      expect(result, trimmed).toBeNull();
    }
  });

  it("recovers an implementation turn that has written nothing yet, in any language", () => {
    for (const trimmed of [
      "The import path in main.js points to utilz.js; it should point to utils.js.",
      "La ruta del import en main.js apunta a utilz.js; debería apuntar a utils.js.",
      "main.js の import が utilz.js を指しています。utils.js が正しいです。"
    ]) {
      const result = runPipeline(input({ trimmed, runGoal: "change" }));
      expect(result?.gateId, trimmed).toBe("text-only-no-action");
      expect(result?.action.kind, trimmed).toBe("recover_plan");
    }
  });

  it("delivers an investigate run's text answer (review, audit, find-and-list)", () => {
    const result = runPipeline(
      input({
        runGoal: "investigate",
        trimmed: "Two bugs: the cart total ignores discounts, and the date parser drops time zones."
      })
    );
    expect(result).toBeNull();
  });

  it("routes chat recoveries from the submit views, not from the answer", () => {
    const deliverable = runPipeline(
      input({
        responseMode: "chat",
        trimmed: "Hier ist eine Übersicht der Zahlen als Tabelle im Text.",
        deliverableFamily: "whiteboard",
        actedThisRequest: false
      })
    );
    expect(deliverable?.action.kind).toBe("recover_plan");
    if (deliverable?.action.kind === "recover_plan") {
      expect(deliverable.action.message).toContain("deliverable");
    }
    expect(
      runPipeline(
        input({
          responseMode: "chat",
          trimmed: "Das Dashboard liegt unter artifacts/q3.html.",
          deliverableFamily: "whiteboard",
          actedThisRequest: true
        })
      )
    ).toBeNull();
    const research = runPipeline(
      input({
        responseMode: "chat",
        trimmed: "La dernière version stable est probablement la 4.2.",
        webIntent: "research"
      })
    );
    expect(research?.action.kind).toBe("recover_plan");
  });

  it("delivers a substantial ask-intent review even when trailing action is narrated", () => {
    const review =
      "Kurz gesagt: ein wirklich sauberes Tool. " +
      "Token in sessionStorage, Retry mit Backoff, Default-Group-Schutz. ".repeat(3) +
      "Bevor ich urteile, prüfe ich noch CORS.";
    const result = runPipeline(
      input({
        responseMode: "code",
        trimmed: review
      })
    );
    expect(result === null || result.action.kind === "deliver").toBe(true);
  });

  it("does not yank a substantial ask answer that names a tool", () => {
    const result = runPipeline(
      input({
        responseMode: "code",
        trimmed:
          "Das Tool ist gut gebaut. Concurrency, Retry-Backoff und Default-Group-Schutz sind stark. ".repeat(
            3
          ) + "Ich würde als Nächstes workspace_search nach undo laufen lassen."
      })
    );
    expect(result === null || result.action.kind === "deliver").toBe(true);
  });

  it("text-only-no-action recovers a short forward-looking plan in fragile code mode", () => {
    const result = runPipeline(input({ trimmed: "Let me now update the file:" }));
    expect(result?.gateId).toBe("text-only-no-action");
    expect(result?.action.kind).toBe("recover_plan");
    if (result?.action.kind === "recover_plan") {
      expect(result.action.code).toBe("text_only_no_action");
    }
  });

  it("runs no heuristic gate for capable or hosted serving", () => {
    for (const servingClass of ["local_capable", "hosted"] as const) {
      const result = runPipeline(
        input({
          servingClass,
          trimmed: "Let me now update the file:"
        })
      );
      expect(result).toBeNull();
    }
  });

  it("does not treat a local code audit as a web-collection detour", () => {
    const ctx = buildFinalTurnGateContext(
      input({
        hasWebCollectTool: true,
        trimmed:
          "I audited the tool. One real bug: SCIM sessions kept a copy of the old token after disconnect.",
        reasoningContent:
          "Let me also do a browser sweep of the app at http://127.0.0.1:8764/index.html."
      })
    );
    // No collection view on this submit: nothing routes to collection mode.
    expect(ctx.signals.shouldRecoverTextOnlyToolPlan).toBe(false);
  });

  it("recovers the narrated follow-on build after a substantial research answer", () => {
    const researchThenBuild =
      "## Atlassian Groups API\n\n" +
      "Org Admin v2 lists groups and deletes one-by-one; SCIM-synced groups are not deletable via API. ".repeat(
        4
      ) +
      "\n\nI'll build the Groups tab into index.html now.";
    const ctx = buildFinalTurnGateContext(
      input({
        responseMode: "code",
        runGoal: "change",
        webResearchRanInHistory: true,
        trimmed: researchThenBuild
      })
    );
    expect(ctx.signals.shouldRecoverTextOnlyToolPlan).toBe(true);
    const result = runPipeline(
      input({
        responseMode: "code",
        runGoal: "change",
        webResearchRanInHistory: true,
        trimmed: researchThenBuild
      })
    );
    expect(result?.gateId).toBe("text-only-no-action");
    expect(result?.action.kind).toBe("recover_plan");
  });

  it("text-only-no-action delivers instead when no recovery route exists (chat, no intents)", () => {
    const result = runPipeline(
      input({
        responseMode: "chat",
        trimmed: "Let me know if you want details, otherwise:"
      })
    );
    expect(result?.gateId).toBe("text-only-no-action");
    expect(result?.action.kind).toBe("deliver");
  });

  it("text-only-no-action targets a >6k-char first analysis", () => {
    const result = runPipeline(
      input({
        runGoal: "change",
        trimmed: `${"analysis ".repeat(700)} — I will implement this next.`
      })
    );
    expect(result?.gateId).toBe("text-only-no-action");
    expect(result?.action.kind).toBe("recover_plan");
  });

  it("delivers a >6k-char code-mode report that points BACKWARD, not forward (G9)", () => {
    const report =
      "The audit is complete. " +
      "Each finding below cites the file it was observed in and the line that produced it. ".repeat(
        80
      ) +
      "All files listed above are on disk and the changes were applied.";
    const result = runPipeline(input({ trimmed: report }));
    expect(result === null || result.action.kind === "deliver").toBe(true);
  });

  it("text-only-no-action recovers on a second substantial text-only turn", () => {
    const result = runPipeline(
      input({
        consecutiveText: 2,
        runGoal: "change",
        trimmed:
          "I will now describe the complete plan to create the file. ".repeat(6) +
          "First the design, then the styles, and also the tests."
      })
    );
    expect(result?.gateId).toBe("text-only-no-action");
    expect(result?.action.kind).toBe("recover_plan");
  });

  it("accepts a genuine final answer (no gate fires)", () => {
    const result = runPipeline(
      input({
        trimmed:
          "The refactor is complete. I extracted the shared helper into money.js and both modules now import it. All checks pass.",
        consecutiveText: 1
      })
    );
    expect(result === null || result.action.kind === "deliver").toBe(true);
  });

  it.each(["local_fragile", "hosted"] as const)(
    "holds a final answer while auto-backgrounded work is in flight (%s)",
    (servingClass) => {
      const result = runPipeline(
        input({
          servingClass,
          trimmed: "Geprüft: Das Programm lässt sich erfolgreich kompilieren und starten.",
          pendingBackgroundShellTasks: [
            { id: "shell_abc", command: "python3 amazed.py", status: "running" }
          ]
        })
      );
      expect(result?.gateId).toBe("background-shell-pending");
      expect(result?.action.kind).toBe("discard_retry");
      if (result?.action.kind === "discard_retry") {
        expect(result.action.controlMessage).toContain("shell_abc");
        expect(result.action.controlMessage).toContain("shell_task");
        // Not the sleep-thrash narrative, and no write as an exit.
        expect(result.action.controlMessage).not.toMatch(/sleep|workspace write/i);
        expect(result.action.controlMessage).not.toMatch(/\bshell_(?:wait|read|kill)\b/);
        // Stopping the task is never the way out (it may be the user's server);
        // reporting that it is still running is.
        expect(result.action.controlMessage).not.toMatch(/action=kill/);
        expect(result.action.controlMessage).toMatch(/still running/);
      }
    }
  );

  it("delivers when no auto-backgrounded work is pending (deliberate servers are not listed)", () => {
    const result = runPipeline(
      input({
        trimmed: "The dev server is running at http://localhost:5173 — open it to try the app.",
        pendingBackgroundShellTasks: []
      })
    );
    expect(result?.gateId).not.toBe("background-shell-pending");
  });
});

describe("unsearched-file-claim gate (fail-open)", () => {
  const claim = "Laut Lizenzen.xlsx lagen die Kosten 2025 bei einem Plus von zehn Prozent.";
  const evidence = (
    overrides: Partial<{
      toolResults: number;
      filesOnlyViaTools: boolean;
      folderFiles: string[];
      requestText: string;
    }> = {}
  ) => ({
    documentToolsRan: false,
    values: new Set<string>(),
    toolResults: 0,
    filesOnlyViaTools: true,
    folderFiles: ["finance/Lizenzen.xlsx", "notes/budget.md"],
    ...overrides
  });

  it("steers once when the answer names a listed file and no tool ran — any language", () => {
    for (const trimmed of [
      claim,
      "Selon finance/Lizenzen.xlsx, les coûts ont augmenté.",
      "budget.mdによると、クラウド予算は増えています。"
    ]) {
      const result = runPipeline(
        input({ responseMode: "chat", trimmed, documentEvidence: evidence() })
      );
      expect(result?.gateId, trimmed).toBe("unsearched-file-claim");
    }
  });

  it("lets a clarifying question and a file the user named pass", () => {
    const question = runPipeline(
      input({
        responseMode: "chat",
        trimmed: "Welches Blatt von Lizenzen.xlsx meinst du, das von 2025 oder 2026?",
        documentEvidence: evidence()
      })
    );
    expect(question?.gateId).not.toBe("unsearched-file-claim");
    const userNamed = runPipeline(
      input({
        responseMode: "chat",
        trimmed: claim,
        documentEvidence: evidence({ requestText: "Vergleiche Lizenzen.xlsx mit dem Vorjahr" })
      })
    );
    expect(userNamed?.gateId).not.toBe("unsearched-file-claim");
    const other = runPipeline(
      input({
        responseMode: "chat",
        trimmed: claim,
        documentEvidence: evidence({ requestText: "Wie war das Budget?" })
      })
    );
    expect(other?.gateId).toBe("unsearched-file-claim");
  });

  it("states what is true and names only the offered file tools", () => {
    const result = runPipeline(
      input({
        responseMode: "chat",
        trimmed: claim,
        offeredToolNames: new Set(["workspace_search", "workspace_read", "web_search"]),
        documentEvidence: evidence()
      })
    );
    expect(result?.gateId).toBe("unsearched-file-claim");
    const action = result?.action as Extract<FinalTurnGateAction, { kind: "discard_retry" }>;
    expect(action.controlMessage).toContain("`finance/Lizenzen.xlsx`");
    expect(action.controlMessage).toContain("workspace_search");
    expect(action.controlMessage).not.toContain("web_search");
    expect(FINAL_TURN_GATES.find((gate) => gate.id === "unsearched-file-claim")?.maxRetries).toBe(
      1
    );
  });

  it("leaves a general answer alone even though the folder matched", () => {
    const gateId = (trimmed: string, overrides: Parameters<typeof evidence>[0] = {}) =>
      runPipeline(input({ responseMode: "chat", trimmed, documentEvidence: evidence(overrides) }))
        ?.gateId;
    const general = "Ein Ringpuffer überschreibt die ältesten Einträge, sobald er voll ist.";
    expect(gateId(general)).not.toBe("unsearched-file-claim");
    // A name that is not listed, or only part of a longer token, is not a claim.
    expect(gateId("Die Datei Preise.xlsx kenne ich nicht.")).not.toBe("unsearched-file-claim");
    expect(gateId("Siehe OldLizenzen.xlsx.bak dafür.")).not.toBe("unsearched-file-claim");
  });

  it("stays out when a tool ran or the files are in context", () => {
    const gateId = (overrides: Parameters<typeof evidence>[0]) =>
      runPipeline(
        input({ responseMode: "chat", trimmed: claim, documentEvidence: evidence(overrides) })
      )?.gateId;
    expect(gateId({ toolResults: 2 })).not.toBe("unsearched-file-claim");
    expect(gateId({ filesOnlyViaTools: false })).not.toBe("unsearched-file-claim");
    expect(gateId({ folderFiles: [] })).not.toBe("unsearched-file-claim");
  });
});

describe("a question is a yield for every text-only route", () => {
  const ask = "Welche Kennzahlen soll das Dashboard enthalten?";
  it("does not recover a deliverable or web route that ends asking", () => {
    for (const overrides of [
      { deliverableFamily: "whiteboard" as const },
      { webIntent: "research" as const }
    ]) {
      const ctx = buildFinalTurnGateContext(
        input({ responseMode: "chat", trimmed: ask, ...overrides })
      );
      expect(ctx.signals.shouldRecoverTextOnlyToolPlan).toBe(false);
      expect(
        runPipeline(input({ responseMode: "chat", trimmed: ask, ...overrides }))?.action.kind
      ).toBe("deliver");
    }
  });

  it("still recovers the same routes when the answer does not ask", () => {
    const dash = buildFinalTurnGateContext(
      input({
        responseMode: "chat",
        trimmed: "Ich baue das Dashboard.",
        deliverableFamily: "whiteboard"
      })
    );
    expect(dash.signals.shouldRecoverTextOnlyToolPlan).toBe(true);
  });
});

describe("numeric-claims gate (Phase 5, fail-open)", () => {
  const evidence = evidenceValues([
    "Lizenzen.xlsx#Kosten!A5:F5  2024: 12,500.00 € · 2025: 13,800.00 €"
  ]);
  const chat = (trimmed: string, documentToolsRan = true) =>
    runPipeline(
      input({
        responseMode: "chat",
        trimmed,
        documentEvidence: { documentToolsRan, values: evidence }
      })
    );

  it("steers once when figures were not in any tool result this submit", () => {
    const result = chat("Die Lizenzkosten stiegen von 12.500 € auf 13.900 € (+11 %).");
    expect(result?.gateId).toBe("numeric-claims");
    expect(result?.action.kind).toBe("discard_retry");
    const action = result?.action as Extract<FinalTurnGateAction, { kind: "discard_retry" }>;
    expect(action.controlMessage).toContain("13.900 €");
    expect(FINAL_TURN_GATES.find((gate) => gate.id === "numeric-claims")?.maxRetries).toBe(1);
  });

  it("asks for a revised answer, never for a tool call it may not need", () => {
    // A finished answer with one unlabelled estimate was told "call the
    // required tool now"; the model re-sent an empty closing message instead.
    const action = chat("Die Lizenzkosten stiegen von 12.500 € auf 13.900 € (+11 %).")
      ?.action as Extract<FinalTurnGateAction, { kind: "discard_retry" }>;
    expect(action.controlMessage).toContain(
      "Required next action: give the answer from what you already observed."
    );
    expect(action.controlMessage).not.toContain("execute_required_tool");
    expect(action.controlMessage).not.toContain("narrated");
  });

  it("writes the revision to the user: a note below a shown answer, the whole answer when it was taken back", () => {
    const revision = (answerShownToUser: boolean) =>
      (
        runPipeline(
          input({
            responseMode: "chat",
            trimmed: "Die Lizenzkosten stiegen von 12.500 € auf 13.900 € (+11 %).",
            documentEvidence: { documentToolsRan: true, values: evidence },
            answerShownToUser
          })
        )?.action as Extract<FinalTurnGateAction, { kind: "discard_retry" }>
      ).controlMessage;
    expect(revision(true)).toContain("The user already sees that answer");
    expect(revision(true)).toContain("repeating the answer the user already sees");
    expect(revision(false)).toContain("write the whole answer again, for them");
    for (const shown of [true, false])
      expect(revision(shown)).toContain("addressing this check or the system instead of the user");
  });

  it("passes figures the tools returned, and stays out of code mode / tool-less submits", () => {
    expect(
      chat("Lizenzkosten 2024: 12.500 €, 2025: 13.800 € (Lizenzen.xlsx · Kosten!C5).")?.gateId
    ).not.toBe("numeric-claims");
    expect(chat("Die Lizenzkosten betragen 13.900 € und 99.000 €.", false)?.gateId).not.toBe(
      "numeric-claims"
    );
    const code = runPipeline(
      input({
        trimmed: "Total 13.900 € and 99.000 €",
        documentEvidence: { documentToolsRan: true, values: evidence }
      })
    );
    expect(code?.gateId).not.toBe("numeric-claims");
  });
});
