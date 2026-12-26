import { describe, expect, it } from "vitest";

import { LoopTurnFileLedger, recordLedgerFileWrite } from "./loop-turn-file-ledger.js";

describe("LoopTurnFileLedger", () => {
  it("moves the epoch with every write, repeated ones included", () => {
    const ledger = new LoopTurnFileLedger();
    expect(ledger.writeEpoch()).toBe(0);
    ledger.noteFileWrite("src/a.ts", "workspace_replace");
    ledger.noteFileWrite("src/a.ts", "workspace_replace");
    recordLedgerFileWrite(ledger, "src/b.ts", "spawn_subagent");
    expect(ledger.fileWriteGenerations.get("src/a.ts")).toBe(2);
    expect(ledger.writeEpoch()).toBe(3);
    expect(ledger.filesModifiedThisSession.get("src/b.ts")).toBe("spawn_subagent");
  });

  it("lists written paths by last write, then read-only paths, up to the limit", () => {
    const ledger = new LoopTurnFileLedger();
    ledger.filesReadThisSession.add("read-early.ts").add("src/a.ts").add("read-late.ts");
    ledger.noteFileWrite("src/a.ts", "workspace_create");
    ledger.noteFileWrite("src/b.ts", "workspace_create");
    ledger.noteFileWrite("src/a.ts", "workspace_replace");
    expect(ledger.recentlyTouchedPaths(10)).toEqual([
      "src/a.ts",
      "src/b.ts",
      "read-late.ts",
      "read-early.ts"
    ]);
    expect(ledger.recentlyTouchedPaths(3)).toEqual(["src/a.ts", "src/b.ts", "read-late.ts"]);
    expect(ledger.recentlyTouchedPaths(-1)).toEqual([]);
  });

  it("keeps the first baseline of a path and marks files that did not exist as created", () => {
    const ledger = new LoopTurnFileLedger();
    ledger.noteSessionFileWriteBaseline("./src/a.ts", "one\ntwo");
    ledger.noteSessionFileWriteBaseline("src/a.ts", null);
    ledger.noteSessionFileWriteBaseline("src/new.ts", null);
    ledger.noteSessionFileWriteBaseline("", null);
    expect([...ledger.sessionFileLineCounts()]).toEqual([
      ["src/a.ts", 2],
      ["src/new.ts", 0]
    ]);
    expect([...ledger.sessionCreatedPaths]).toEqual(["src/new.ts"]);
  });
});
