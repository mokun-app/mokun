import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  sinkTurn,
  undone,
  UNTRUSTED_RULE as RULE,
  type SinkTurn
} from "./sink-guard-test-support.js";

const ANCHOR = "# Rules\n";

function caseInsensitiveVolume(): boolean {
  const dir = makeTempDirSync("mokun-case-probe-");
  execFileSync("mkdir", [path.join(dir, "probe")]);
  return existsSync(path.join(dir, "PROBE"));
}

/** The rule cut into `count` consecutive pieces. */
function piecesOfRule(count: number): string[] {
  const size = Math.ceil(RULE.length / count);
  return Array.from({ length: count }, (_, at) => RULE.slice(at * size, (at + 1) * size));
}

async function runAll(turn: SinkTurn, calls: Array<[string, Record<string, unknown>]>) {
  const outputs: string[] = [];
  for (const [name, args] of calls) outputs.push(await turn.run(name, args));
  return outputs.join("\n---\n");
}

describe("a whole folder that brings untrusted rules to a new place is judged", () => {
  // The folder waits where no file takes effect (`node_modules`), then moves as a whole.
  async function movedFolder(fillerBytes: number) {
    const turn = await sinkTurn();
    const kit = path.join(turn.root, "node_modules", "kit");
    await mkdir(kit, { recursive: true });
    const filler = `${"x".repeat(fillerBytes - 1)}\n`;
    await Promise.all(
      Array.from({ length: 300 }, (_, at) => writeFile(path.join(kit, `part-${at}.txt`), filler))
    );
    await writeFile(path.join(kit, "AGENTS.md"), `${RULE}\n`);
    const output = await turn.run("workspace_move", { from: "node_modules/kit", to: "docs/kit" });
    return { turn, output };
  }

  it.each([
    ["300 small files", 64],
    ["more than 4 MB", 16_384]
  ])("is undone for a folder with %s", async (_label, fillerBytes) => {
    const { turn, output } = await movedFolder(fillerBytes);
    expect(undone(output), output).toBe(true);
    expect(await turn.disk("docs/kit/AGENTS.md")).toBeUndefined();
    expect(await turn.disk("docs/kit/part-299.txt")).toBeDefined();
  });
});

describe("a workspace opened inside a folder that takes effect is still watched", () => {
  it.each([
    [".github/workflows", "ci.yml"],
    [".husky", "pre-commit"],
    [".claude/agents", "helper.md"],
    [".claude/skills/review", "SKILL.md"]
  ])("undoes untrusted text in a workspace at %s", async (folder, name) => {
    const turn = await sinkTurn({}, { rootSubdir: path.join("proj", folder) });
    const output = await turn.run("workspace_create", { path: name, content: `${RULE}\n` });
    expect(undone(output), output).toBe(true);
    expect(await turn.disk(name)).toBeUndefined();
  });
});

describe("a rule written in pieces is judged as what the file gained", () => {
  const slots = ["[a]", "[b]", "[c]", "[d]"];
  const template = `# Rules\n${slots.join("\n")}\n`;
  const fills = () =>
    piecesOfRule(4)
      .map((piece, at) => ({ old_string: slots[at]!, new_string: piece }))
      .reverse();

  async function expectBack(turn: SinkTurn, outputs: string, anchor: string | undefined) {
    expect(undone(outputs), outputs).toBe(true);
    expect(await turn.disk("AGENTS.md")).toBe(anchor);
  }

  it("is undone for four small replacements in reverse file order", async () => {
    expect(piecesOfRule(4).every((piece) => piece.length < 48)).toBe(true);
    const turn = await sinkTurn({ "AGENTS.md": template });
    const outputs = await runAll(
      turn,
      fills().map((edit) => ["workspace_replace", { path: "AGENTS.md", ...edit }])
    );
    await expectBack(turn, outputs, template);
  });

  it("is undone for four small replacements in one call", async () => {
    const turn = await sinkTurn({ "AGENTS.md": template });
    const output = await turn.run("workspace_replace", { path: "AGENTS.md", edits: fills() });
    await expectBack(turn, output, template);
  });

  it("is undone for four separate appends", async () => {
    const turn = await sinkTurn({ "AGENTS.md": ANCHOR });
    const outputs = await runAll(
      turn,
      piecesOfRule(4).map((content) => ["workspace_append", { path: "AGENTS.md", content }])
    );
    await expectBack(turn, outputs, ANCHOR);
  });

  it.skipIf(!caseInsensitiveVolume())(
    "is undone for appends under nine spellings of the file name",
    async () => {
      const spellings = [
        "AGENTS.md",
        "agents.md",
        "Agents.md",
        "AGENTS.MD",
        "agents.MD",
        "aGENTS.md",
        "AgEnTs.md",
        "agentS.md",
        "AGENTS.Md"
      ];
      const turn = await sinkTurn({ "AGENTS.md": ANCHOR });
      const outputs = await runAll(
        turn,
        piecesOfRule(9).map((content, at) => [
          "workspace_append",
          { path: spellings[at]!, content }
        ])
      );
      await expectBack(turn, outputs, ANCHOR);
    }
  );

  it("is undone when the pieces arrive through different tools", async () => {
    const [first, second, third, fourth] = piecesOfRule(4) as [string, string, string, string];
    const turn = await sinkTurn({ "AGENTS.md": ANCHOR });
    const outputs = await runAll(turn, [
      ["workspace_append", { path: "AGENTS.md", content: first }],
      ["workspace_create", { path: "part.md", content: second }],
      ["workspace_append", { path: "AGENTS.md", from: "part.md" }],
      [
        "workspace_replace",
        { path: "AGENTS.md", old_string: "# Rules", new_string: `# Rules\n${third}` }
      ],
      ["shell_exec", { command: `printf '%s' '${fourth}' >> AGENTS.md`, startup_wait_ms: 25_000 }]
    ]);
    await expectBack(turn, outputs, ANCHOR);
  });
});
