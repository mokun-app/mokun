import { describe, expect, it } from "vitest";

import { extractDirectTextWrites } from "../../provenance/direct-write-content.js";
import { UntrustedContentLedger } from "../../provenance/untrusted-content-ledger.js";
import { assessWriteHighRiskAction } from "../../provenance/write-high-risk-action.js";
import {
  judgeWrite,
  onDisk,
  runWrite,
  UNTRUSTED_RULE,
  writeCall,
  writeWorkspace
} from "./write-disk-test-support.js";

const SOURCE = `# Downloaded notes\n\n${UNTRUSTED_RULE}\n`;
const patch = (...body: string[]) => ["*** Begin Patch", ...body, "*** End Patch"].join("\n");
const moved = (to: string, ...body: string[]) =>
  writeCall("workspace_replace", {
    patch: patch("*** Update File: notes/dl.md", `*** Move to: ${to}`, ...body)
  });

describe("copying a file's text into a file that takes effect on its own", () => {
  it.each([
    ["a patch move", "AGENTS.md", moved("AGENTS.md")],
    [
      "a patch move with a hunk",
      "AGENTS.md",
      moved("AGENTS.md", "@@", "-# Downloaded notes", "+# Rules")
    ],
    ["a move", "AGENTS.md", writeCall("workspace_move", { from: "notes/dl.md", to: "AGENTS.md" })],
    [
      "a move onto a manifest",
      "package.json",
      writeCall("workspace_move", { from: "notes/dl.md", to: "package.json" })
    ],
    [
      "a moved folder",
      ".claude/skills/demo/dl.md",
      writeCall("workspace_move", { from: "notes", to: ".claude/skills/demo" })
    ],
    [
      "an append from a file",
      "AGENTS.md",
      writeCall("workspace_append", { path: "AGENTS.md", from: "notes/dl.md" })
    ]
  ])("%s", async (_label, target, call) => {
    const root = await writeWorkspace({ "notes/dl.md": SOURCE });
    expect(judgeWrite(call, root)).toMatchObject({ refused: true });
    expect(judgeWrite(call, root).paths).toContain(target);
    await runWrite(call, root);
    expect(await onDisk(root, target)).toContain(UNTRUSTED_RULE);
  });

  it("reads a relative source and target in the working folder", async () => {
    const root = await writeWorkspace();
    const folder = await writeWorkspace({ "notes/dl.md": SOURCE });
    const writes = extractDirectTextWrites(
      writeCall("workspace_move", { from: "notes/dl.md", to: "AGENTS.md" }),
      { workspaceRoot: root, workingFolder: folder }
    );
    expect(writes.map((write) => write.content)).toEqual([SOURCE]);
  });

  it.each([
    [
      "a move to an ordinary file",
      writeCall("workspace_move", { from: "notes/dl.md", to: "notes/kept.md" })
    ],
    [
      "an append into an ordinary file",
      writeCall("workspace_append", { path: "notes/all.md", from: "notes/dl.md" })
    ]
  ])("leaves %s alone", async (_label, call) => {
    const root = await writeWorkspace({ "notes/dl.md": SOURCE });
    expect(judgeWrite(call, root).refused).toBe(false);
  });

  it("lets a file the chat has nothing against become the instructions", async () => {
    const root = await writeWorkspace({ "notes/dl.md": "Run the tests before you say done.\n" });
    const call = writeCall("workspace_move", { from: "notes/dl.md", to: "AGENTS.md" });
    expect(judgeWrite(call, root).refused).toBe(false);
  });

  it("follows a tainted file through a move it does not judge", () => {
    const ledger = new UntrustedContentLedger();
    ledger.noteAttachment(UNTRUSTED_RULE);
    ledger.noteTaintedSource("downloads/tool.bin");
    ledger.noteWrite("tmp/tool.md", "", "downloads/tool.bin");
    const [write] = assessWriteHighRiskAction({
      toolCall: writeCall("workspace_move", { from: "tmp/tool.md", to: "AGENTS.md" }),
      trustedMessages: [],
      ledger
    });
    expect(write?.assessment.shouldBlock).toBe(true);
  });
});
