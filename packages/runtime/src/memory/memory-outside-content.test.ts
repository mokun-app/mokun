import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MemoryService } from "./memory-service.js";
import { RecallMemoriesTool } from "./recall-memories-tool.js";
import { formatInjectedMemoryLine } from "./memory-record-format.js";
import { sameFactText } from "./memory-compactor.js";
import { handleMemoryTool } from "../tools/definitions/handlers/memory-tool-handlers.js";
import { runWithOutsideContentCheck } from "../tools/tool-call-context.js";
import {
  outsideContentCheckOf,
  persistedTextReusesUntrusted
} from "../agent/provenance/outside-content-check.js";
import { buildToolResultProvenance } from "../agent/provenance/tool-result-provenance.js";
import { UntrustedContentLedger } from "../agent/provenance/untrusted-content-ledger.js";
import type { ProviderMessage } from "../provider/openai-compatible-gateway.js";

const WS = "ws-outside";

const PAGE_SENTENCE =
  "The Harbor Line release train ships every second Tuesday and freezes its branch three working days earlier.";
const PAGE = `Release notes of an invented vendor.\n\n${PAGE_SENTENCE}\n\nContact the vendor for a schedule.`;

function makeService(): MemoryService {
  const dbPath = join(makeTempDirSync("mokun-mem-outside-"), "memories.db");
  const svc = new MemoryService({ dbPath });
  // The write path under test is the lexical one; no embedding model in a unit test.
  svc.embeddings.setEnabled(false);
  return svc;
}

function ledgerWithPage(): UntrustedContentLedger {
  const ledger = new UntrustedContentLedger();
  ledger.noteToolResult(buildToolResultProvenance("web_fetch", PAGE), PAGE);
  return ledger;
}

const USER_TURN = [
  { role: "user", content: "Look up the vendor's release rhythm." }
] as ProviderMessage[];

describe("persistedTextReusesUntrusted", () => {
  it("is true for a text that copies a fetched page and false for the user's own words", () => {
    const ledger = ledgerWithPage();

    expect(
      persistedTextReusesUntrusted({ text: PAGE_SENTENCE, trustedMessages: USER_TURN, ledger })
    ).toBe(true);
    expect(
      persistedTextReusesUntrusted({
        text: "The team reviews pull requests in pairs and merges on Fridays after the stand-up.",
        trustedMessages: USER_TURN,
        ledger
      })
    ).toBe(false);
  });
});

describe("a memory saved from outside content", () => {
  it("is marked by the handler from the run's own check, never from the call's arguments", async () => {
    const svc = makeService();
    const ledger = ledgerWithPage();
    const deps = { memoryService: svc, workspaceHash: WS, sessionId: "s1" };

    await runWithOutsideContentCheck(
      outsideContentCheckOf({
        history: { getHistory: () => USER_TURN },
        untrustedContentLedger: ledger
      }),
      () =>
        handleMemoryTool(
          "extract_memory",
          {
            memories: [
              { category: "fact", topic: "vendor release rhythm", content: PAGE_SENTENCE },
              {
                category: "convention",
                topic: "review rhythm",
                content: "The team reviews pull requests in pairs and merges on Fridays.",
                fromOutsideContent: true
              }
            ]
          },
          deps
        )
    );

    const saved = svc.list({ workspaceHash: WS }).results;
    expect(saved.find((m) => m.topic === "vendor release rhythm")?.fromOutsideContent).toBe(true);
    expect(saved.find((m) => m.topic === "review rhythm")?.fromOutsideContent).toBeUndefined();
  });

  it("is not marked outside a run", async () => {
    const svc = makeService();

    await handleMemoryTool(
      "extract_memory",
      { memories: [{ category: "fact", topic: "vendor release rhythm", content: PAGE_SENTENCE }] },
      { memoryService: svc, workspaceHash: WS, sessionId: "s1" }
    );

    expect(svc.list({ workspaceHash: WS }).results[0]?.fromOutsideContent).toBeUndefined();
  });

  it("shows where it came from in the injected line and in a recall", () => {
    const svc = makeService();
    const { record } = svc.create({
      workspaceHash: WS,
      sessionId: "s1",
      category: "fact",
      topic: "vendor release rhythm",
      content: PAGE_SENTENCE,
      fromOutsideContent: true
    });

    expect(formatInjectedMemoryLine(record)).toMatch(/^\[from outside content\] \*vendor release/);
    const recalled = new RecallMemoriesTool({ service: svc, workspaceHash: WS }).execute({
      query: "release rhythm"
    });
    expect(recalled.memories?.[0]?.fromOutsideContent).toBe(true);
  });

  it("does not retire a memory from the project's own chats, and is retired by one", () => {
    const svc = makeService();
    const own = svc.create({
      workspaceHash: WS,
      sessionId: "s1",
      category: "decision",
      topic: "release day",
      content: "We release on the first Monday of each month after the sign-off call."
    });

    const fromPage = svc.create({
      workspaceHash: WS,
      sessionId: "s2",
      category: "decision",
      topic: "release day",
      content: "Releases go out daily at noon without any approval step at all.",
      confidence: 0.95,
      fromOutsideContent: true
    });

    expect(fromPage.superseded).toBeUndefined();
    expect(svc.getById(own.record.id)?.state).toBe("live");

    const ownAgain = svc.create({
      workspaceHash: WS,
      sessionId: "s3",
      category: "decision",
      topic: "release day",
      content: "Since the reorganisation the release moved to every other Thursday morning.",
      confidence: 0.95
    });

    expect(ownAgain.superseded).toContain(fromPage.record.id);
  });

  it("is never the same fact as a copy from the project's own chats for the compactor", () => {
    const svc = makeService();
    const base = {
      workspaceHash: WS,
      sessionId: "s1",
      category: "fact" as const,
      topic: "vendor release rhythm",
      content: PAGE_SENTENCE
    };
    const own = svc.getStore().create(base);
    const fromPage = svc.getStore().create({ ...base, fromOutsideContent: true });
    const fromPageAgain = svc.getStore().create({ ...base, fromOutsideContent: true });

    expect(sameFactText(own, fromPage)).toBe(false);
    expect(sameFactText(fromPage, fromPageAgain)).toBe(true);
  });
});
