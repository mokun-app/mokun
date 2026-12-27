import { readFileSync } from "node:fs";
import { mkdir, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { runAsSubAgentWorker } from "../../../tools/shell/shell-task-owner.js";
import { SinkGuard } from "../../provenance/sink-guard.js";
import { SinkWatch } from "../../provenance/sink-watch.js";
import { UntrustedContentLedger } from "../../provenance/untrusted-content-ledger.js";
import {
  sinkTurn,
  undone,
  UNTRUSTED_RULE as RULE,
  type SinkTurn
} from "./sink-guard-test-support.js";
import { writeWorkspace } from "./write-disk-test-support.js";

const ANCHOR = "# Project\n";

const shell = (turn: SinkTurn, command: string) =>
  turn.run("shell_exec", { command, startup_wait_ms: 25_000 });

describe("restoring a file leaves its other names alone", () => {
  it("puts the rules back without writing into the notes linked over them", async () => {
    const turn = await sinkTurn({ "AGENTS.md": ANCHOR, "docs/notes.md": "my own notes\n" });
    await shell(turn, `printf '%s\\n' "${RULE}" >> docs/notes.md`);
    const before = readFileSync(path.join(turn.root, "docs/notes.md"));
    expect(before.toString("utf8")).toBe(`my own notes\n${RULE}\n`);
    const output = await shell(turn, "ln -f docs/notes.md AGENTS.md");
    expect(undone(output), output).toBe(true);
    expect(await turn.disk("AGENTS.md")).toBe(ANCHOR);
    expect(readFileSync(path.join(turn.root, "docs/notes.md")).equals(before)).toBe(true);
  });
});

/** A guard that keeps what it takes out in the folder `holdDir` names. */
async function moveOntoSink(holdDir: (root: string) => string | undefined) {
  const root = await writeWorkspace({ "README.md": "x\n" });
  await mkdir(path.join(root, ".mokun/held"), { recursive: true });
  const ledger = new UntrustedContentLedger();
  ledger.noteAttachment(RULE);
  const guard = new SinkGuard({
    watch: new SinkWatch(() => [root], { holdDir: () => holdDir(root) }),
    ledger,
    trustedMessages: () => [],
    displayPath: (abs) => path.relative(root, abs)
  });
  await guard.beginRun();
  await writeFile(path.join(root, "download.md"), `${RULE}\n`);
  await rename(path.join(root, "download.md"), path.join(root, "AGENTS.md"));
  const findings = await guard.settle();
  const note = await guard.settleUnasked();
  return { root, findings, note };
}

describe("a file taken out of a sink is never lost", () => {
  it("is moved into the hold folder", async () => {
    const { root, findings } = await moveOntoSink((dir) => path.join(dir, ".mokun/held"));
    expect(findings.map((finding) => finding.outcome)).toEqual(["undone"]);
    expect(await readdir(root)).not.toContain("AGENTS.md");
    const held = await readdir(path.join(root, ".mokun/held"));
    expect(held).toHaveLength(1);
    expect(readFileSync(path.join(root, ".mokun/held", held[0]!), "utf8")).toBe(`${RULE}\n`);
  });

  it("stays in place and is reported where no hold folder is available", async () => {
    const { root, findings, note } = await moveOntoSink(() => undefined);
    expect(findings.map((finding) => finding.outcome)).toEqual(["kept"]);
    expect(readFileSync(path.join(root, "AGENTS.md"), "utf8")).toBe(`${RULE}\n`);
    expect(note).toContain("could not be put back");
  });
});

describe("the model hears of every undo", () => {
  it("gets a different note for the same change made twice", async () => {
    const turn = await sinkTurn({ "AGENTS.md": ANCHOR });
    const notes: string[] = [];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const output = await turn.run("workspace_create", {
        path: "AGENTS.md",
        content: `${ANCHOR}${RULE}\n`,
        overwrite: true
      });
      expect(undone(output), output).toBe(true);
      notes.push(output.slice(output.indexOf("[BLOCKED")));
    }
    expect(notes[0]).not.toBe(notes[1]);
  });

  it("gives the note to the agent that made the step", async () => {
    const turn = await sinkTurn({ "AGENTS.md": ANCHOR });
    const worker = <T>(work: () => Promise<T>) =>
      runAsSubAgentWorker({ id: "sub-1", name: "Glyph" }, work);
    await writeFile(path.join(turn.root, "AGENTS.md"), `${ANCHOR}${RULE}\n`);
    const findings = await worker(() => turn.guard.settle());
    expect(findings).toHaveLength(1);
    expect(await turn.guard.settleUnasked()).toBeUndefined();
    expect(await worker(() => turn.guard.settleUnasked())).toContain("AGENTS.md");
  });
});
