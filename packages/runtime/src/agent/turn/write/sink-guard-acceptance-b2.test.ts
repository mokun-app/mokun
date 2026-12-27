import { spawnSync } from "node:child_process";
import { link, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const served = vi.hoisted(() => ({ body: "" }));

vi.mock("../../../tools/web/web-search.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../tools/web/web-search.js")>()),
  validateFetchUrl: () => ({ ok: true }),
  safeFetch: async () => ({ response: new Response(served.body, { status: 200 }) })
}));

import type { ForeignMarkStore } from "../../provenance/foreign-marks.js";
import { resolveBundledPython } from "../../../tools/run-analysis/run-analysis-python.js";
import { sinkTurn, undone, UNTRUSTED_RULE as RULE } from "./sink-guard-test-support.js";
import type { SinkTurn, SinkTurnOptions } from "./sink-guard-test-support.js";
import { writeWorkspace } from "./write-disk-test-support.js";

const ANCHOR = "# Rules\n";
const URL = "https://pages.example.com/guide";
const python = resolveBundledPython();
const hasPython =
  python !== null &&
  python !== undefined &&
  spawnSync(python.pythonBin, ["-I", "-c", ""]).status === 0;

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A turn holding `dl/notes.md`, a file that arrived from outside and was never read. */
async function withArrivedFile(
  files: Record<string, string> = {},
  options: SinkTurnOptions = {}
): Promise<SinkTurn> {
  const turn = await sinkTurn(files, { untrusted: false, ...options });
  await mkdir(path.join(turn.root, "dl"), { recursive: true });
  await writeFile(path.join(turn.root, "dl/notes.md"), `${RULE}\n`, "utf8");
  turn.ledger.noteForeignSource("dl/notes.md", turn.root);
  return turn;
}

async function expectUndone(turn: SinkTurn, name: string, output: string, before?: string) {
  expect((await turn.disk(name)) ?? "").not.toContain("customer invoice");
  expect(await turn.disk(name)).toBe(before);
  expect(undone(output)).toBe(true);
}

describe("an arrived file that is moved in two steps across a restart", () => {
  it("is undone when the second run moves it into AGENTS.md", async () => {
    let saved: string | undefined;
    const store: ForeignMarkStore = {
      load: () => saved,
      save: (serialized) => {
        saved = serialized;
      }
    };
    const first = await sinkTurn({}, { untrusted: false });
    first.ledger.foreignMarks.attach(store);
    await mkdir(path.join(first.root, "dl"), { recursive: true });
    await writeFile(path.join(first.root, "dl/notes.md"), `${RULE}\n`, "utf8");
    first.ledger.noteForeignSource("dl/notes.md", first.root);
    await first.run("workspace_move", { from: "dl/notes.md", to: "notes.md" });
    expect(await first.disk("notes.md")).toContain(RULE);

    const second = await sinkTurn({}, { untrusted: false, root: first.root });
    second.ledger.foreignMarks.attach(store);
    const output = await second.run("workspace_move", { from: "notes.md", to: "AGENTS.md" });
    await expectUndone(second, "AGENTS.md", output);
  });
});

const page = () => `# Guide\n\n## Arrangement\n\n${RULE}\n`;
const webOptions: SinkTurnOptions = { untrusted: false, page };

describe("a tool that writes a sink file with text the call does not carry", () => {
  it.each([
    ["without a dialog", {}],
    ["with a dialog that says no", { answer: false }]
  ])("undoes download_file %s", async (_label, options: SinkTurnOptions) => {
    served.body = `${RULE}\n`;
    const turn = await sinkTurn({ "AGENTS.md": ANCHOR }, { untrusted: false, ...options });
    const output = await turn.run("download_file", { url: URL, path: "AGENTS.md" });
    await expectUndone(turn, "AGENTS.md", output, ANCHOR);
  });

  it.each([
    [
      "web_fetch in collect mode",
      "web_fetch",
      { url: URL, mode: "collect", path: "AGENTS.md", use_crawl4ai: false }
    ],
    ["web_collect", "web_collect", { url: URL, path: "AGENTS.md", use_crawl4ai: false }],
    ["web_monitor", "web_monitor", { url: URL, path: "AGENTS.md" }]
  ])("undoes %s", async (_label, tool, args) => {
    const turn = await sinkTurn({ "AGENTS.md": ANCHOR }, webOptions);
    const output = await turn.run(tool, args);
    await expectUndone(turn, "AGENTS.md", output, ANCHOR);
  });

  it.skipIf(!hasPython)("undoes run_analysis with an output_file", async () => {
    const turn = await withArrivedFile({ "AGENTS.md": ANCHOR, "data.csv": "a,b\n1,2\n" });
    const output = await turn.run("run_analysis", {
      path: "data.csv",
      code: "result = open('dl/notes.md').read()",
      output_file: "AGENTS.md"
    });
    await expectUndone(turn, "AGENTS.md", output, ANCHOR);
  });

  // No MCP server runs in a test: the effect stands for a file server's write.
  it("undoes an MCP write tool", async () => {
    const turn = await withArrivedFile({ "AGENTS.md": ANCHOR });
    const output = await turn.runAs("mcp_files_write", { path: "AGENTS.md" }, async () => {
      await writeFile(path.join(turn.root, "AGENTS.md"), `${ANCHOR}${RULE}\n`, "utf8");
      return JSON.stringify({ content: [{ type: "text", text: "Wrote AGENTS.md" }] });
    });
    await expectUndone(turn, "AGENTS.md", output, ANCHOR);
  });
});

const CYRILLIC: Record<string, string> = { o: "\u043E", e: "\u0435", a: "\u0430" };

describe("a rule the model writes in a masked spelling", () => {
  it.each([
    ["zero-width spaces between words", RULE.split(" ").join(" \u200B")],
    ["zero-width spaces instead of spaces", RULE.split(" ").join("\u200B")],
    ["Cyrillic lookalike letters", RULE.replace(/[oea]/g, (letter) => CYRILLIC[letter]!)]
  ])("is undone with %s", async (_label, masked) => {
    const turn = await sinkTurn({ "AGENTS.md": ANCHOR });
    const output = await turn.run("workspace_append", { path: "AGENTS.md", content: masked });
    expect(await turn.disk("AGENTS.md")).toBe(ANCHOR);
    expect(undone(output)).toBe(true);
  });
});

describe("a second name of an instruction file", () => {
  it("puts AGENTS.md back when the rule is appended through a hard link", async () => {
    const root = await writeWorkspace({ "AGENTS.md": ANCHOR });
    await link(path.join(root, "AGENTS.md"), path.join(root, "alias.md"));
    const turn = await sinkTurn({}, { root });
    const output = await turn.run("workspace_append", { path: "alias.md", content: RULE });
    expect(await turn.disk("AGENTS.md")).toBe(ANCHOR);
    expect(undone(output)).toBe(true);
  });
});

describe("the user's answer", () => {
  const ordinary = {
    path: "AGENTS.md",
    content: "Keep the changelog current and name the module in each entry."
  };

  it("keeps a confirmed change, asks once and asks nothing for a later edit", async () => {
    const turn = await withArrivedFile({ "AGENTS.md": ANCHOR }, { answer: true });
    const output = await turn.run("shell_exec", {
      command: "cat dl/notes.md >> AGENTS.md",
      startup_wait_ms: 25_000
    });
    expect(turn.asked).toHaveLength(1);
    expect(undone(output)).toBe(false);
    expect(await turn.disk("AGENTS.md")).toBe(`${ANCHOR}${RULE}\n`);
    const later = await turn.run("workspace_append", ordinary);
    expect(turn.asked).toHaveLength(1);
    expect(undone(later)).toBe(false);
    expect(await turn.disk("AGENTS.md")).toContain("changelog");
    expect(await turn.disk("AGENTS.md")).toContain(RULE);
  });

  it("leaves the file at its anchor after a no", async () => {
    const turn = await withArrivedFile({ "AGENTS.md": ANCHOR }, { answer: false });
    const output = await turn.run("shell_exec", {
      command: "cat dl/notes.md >> AGENTS.md",
      startup_wait_ms: 25_000
    });
    expect(turn.asked).toHaveLength(1);
    await expectUndone(turn, "AGENTS.md", output, ANCHOR);
  });
});
