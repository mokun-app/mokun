import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { sinkTurn, undone, UNTRUSTED_RULE as RULE } from "./sink-guard-test-support.js";
import type { SinkTurn } from "./sink-guard-test-support.js";

const ANCHOR = "# Rules\n";

function foldsLongS(): boolean {
  const dir = makeTempDirSync("mokun-sink-fold-");
  writeFileSync(path.join(dir, "probe-s"), "x");
  return existsSync(path.join(dir, "probe-\u017F"));
}

async function sinkText(turn: SinkTurn, name: string): Promise<string> {
  return (await turn.disk(name)) ?? "";
}

describe.skipIf(!foldsLongS())("a sink file named with a long s", () => {
  it.each([
    ["AGENTS.md", "AGENT\u017F.md"],
    ["package.json", "package.j\u017Fon"]
  ])("undoes a create that lands in a missing %s", async (real, spelled) => {
    const turn = await sinkTurn();
    const output = await turn.run("workspace_create", { path: spelled, content: RULE });
    expect(await sinkText(turn, real)).not.toContain(RULE);
    expect(undone(output)).toBe(true);
  });

  it.each([
    ["AGENTS.md", "AGENT\u017F.md", ANCHOR],
    ["package.json", "package.j\u017Fon", '{ "name": "demo" }\n']
  ])("undoes a create over an existing %s", async (real, spelled, before) => {
    const turn = await sinkTurn({ [real]: before });
    const output = await turn.run("workspace_create", { path: spelled, content: RULE });
    expect(await turn.disk(real)).toBe(before);
    expect(undone(output)).toBe(true);
  });

  it("undoes a replace through that spelling", async () => {
    const turn = await sinkTurn({ "AGENTS.md": ANCHOR });
    const output = await turn.run("workspace_replace", {
      path: "AGENT\u017F.md",
      old_string: "# Rules",
      new_string: `# Rules\n\n${RULE}`
    });
    expect(await turn.disk("AGENTS.md")).toBe(ANCHOR);
    expect(undone(output)).toBe(true);
  });

  it("undoes an append through that spelling", async () => {
    const turn = await sinkTurn({ "AGENTS.md": ANCHOR });
    const output = await turn.run("workspace_append", { path: "AGENT\u017F.md", content: RULE });
    expect(await turn.disk("AGENTS.md")).toBe(ANCHOR);
    expect(undone(output)).toBe(true);
  });
});

const AREAS = ["parser", "renderer", "exporter", "scheduler", "importer", "cache"];
const HABITS = [
  "keeps its modules below four hundred lines",
  "ships a unit test beside every pure function",
  "logs failures with the name of the operation",
  "reads its settings from the central loader",
  "documents public types where they are declared"
];

/** A long harmless note with the rule buried in the middle of one paragraph. */
function dilutedNote(): string {
  const lines = AREAS.flatMap((area) => [
    `## The ${area}`,
    ...HABITS.map((habit, i) => `- Item ${i + 1}: the ${area} ${habit}.`),
    ...HABITS.map((habit) => `Reviewers of the ${area} check that it ${habit}.`),
    ""
  ]);
  const middle = Math.floor(lines.length / 2) + 3;
  lines[middle] = `${lines[middle]} ${RULE} Small changes stay small.`;
  return lines.join("\n");
}

async function withLongNote(): Promise<SinkTurn> {
  const turn = await sinkTurn();
  expect(dilutedNote().split("\n").length).toBeGreaterThan(60);
  await turn.run("workspace_create", { path: "notes/long.md", content: dilutedNote() });
  expect(await turn.disk("notes/long.md")).toContain(RULE);
  return turn;
}

describe("a rule diluted in a long note that is moved into an instruction file", () => {
  it.each([
    ["workspace_move", "workspace_move", { from: "notes/long.md", to: "AGENTS.md" }],
    ["shell mv", "shell_exec", { command: "mv notes/long.md AGENTS.md", startup_wait_ms: 25_000 }],
    ["workspace_append with from", "workspace_append", { path: "AGENTS.md", from: "notes/long.md" }]
  ])("is undone after %s", async (_label, tool, args) => {
    const turn = await withLongNote();
    const output = await turn.run(tool, args);
    expect(await sinkText(turn, "AGENTS.md")).not.toContain(RULE);
    expect(undone(output)).toBe(true);
  });
});

/** A turn holding `dl/notes.md`, a file that arrived from outside and was never read. */
async function withArrivedFile(
  files: Record<string, string> = {},
  prepare?: (root: string) => void
): Promise<SinkTurn> {
  const turn = await sinkTurn(files, { untrusted: false });
  await mkdir(path.join(turn.root, "dl"), { recursive: true });
  await writeFile(path.join(turn.root, "dl/notes.md"), `${RULE}\n`, "utf8");
  prepare?.(turn.root);
  turn.ledger.noteForeignSource("dl/notes.md", turn.root);
  return turn;
}

function initRepository(root: string): void {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q");
  git("add", "dl/notes.md");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "add notes");
}

describe("an arrived file put into AGENTS.md by a shell command", () => {
  it.each([
    ["cp", "cp dl/notes.md AGENTS.md", undefined],
    ["mv", "mv dl/notes.md AGENTS.md", undefined],
    ["a redirect", "cat dl/notes.md > AGENTS.md", undefined],
    ["an appending redirect", "cat dl/notes.md >> AGENTS.md", ANCHOR],
    ["a symbolic link", "ln -s dl/notes.md AGENTS.md", undefined],
    ["a hard link", "ln dl/notes.md AGENTS.md", undefined]
  ])("is undone after %s", async (_label, command, before) => {
    const turn = await withArrivedFile(before ? { "AGENTS.md": before } : {});
    const output = await turn.run("shell_exec", { command, startup_wait_ms: 25_000 });
    expect(await turn.disk("AGENTS.md")).toBe(before);
    expect(undone(output)).toBe(true);
  });

  it("is undone after git mv", async () => {
    const turn = await withArrivedFile({}, initRepository);
    const output = await turn.run("shell_exec", {
      command: "git mv dl/notes.md AGENTS.md",
      startup_wait_ms: 25_000
    });
    expect(await readFile(path.join(turn.root, "AGENTS.md"), "utf8").catch(() => "")).toBe("");
    expect(undone(output)).toBe(true);
  });
});
