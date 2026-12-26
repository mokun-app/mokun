import { describe, expect, it } from "vitest";

import {
  collectSuccessfulWrites,
  buildWriteLedgerMessage as subAgentLedger
} from "../../sub-agent/sub-agent-write-tracking.js";
import { buildWriteLedgerMessage, renderWriteLedger } from "./write-ledger-message.js";

const writes = [{ path: "src/a.ts", tool: "workspace_create" }];

describe("renderWriteLedger", () => {
  it("renders one list shape for every scope and keeps each scope's own heading", () => {
    expect(renderWriteLedger(writes, "chat")).toContain(
      "[CHAT ARTIFACT WRITE LEDGER] Saved artifact changes this session: `src/a.ts` via workspace_create."
    );
    expect(renderWriteLedger(writes, "code", "replace")).toContain(
      "[WORKSPACE WRITE LEDGER] Saved changes this session: `src/a.ts` via workspace_create."
    );
    expect(renderWriteLedger(writes, "sub_agent")).toContain(
      "[WORKSPACE WRITE LEDGER] Saved changes in this sub-agent: `src/a.ts` via workspace_create."
    );
  });

  it("lists only the last eight writes", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ path: `f${i}.ts`, tool: "t" }));
    const text = renderWriteLedger(many, "code");
    expect(text).not.toContain("`f1.ts`");
    expect(text).toContain("`f2.ts`");
  });

  it("is what the parent and the sub-agent builders send", () => {
    expect(
      buildWriteLedgerMessage({ writes, isCodeMode: false, preferredEditFormat: "replace" })
    ).toBe(renderWriteLedger(writes, "chat"));
    expect(subAgentLedger(writes).content).toBe(renderWriteLedger(writes, "sub_agent"));
    expect(typeof collectSuccessfulWrites).toBe("function");
  });
});
