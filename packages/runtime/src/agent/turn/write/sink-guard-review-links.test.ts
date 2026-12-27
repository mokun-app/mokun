import { execFileSync } from "node:child_process";
import { symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import {
  sinkTurn,
  undone,
  UNTRUSTED_RULE as RULE,
  type SinkTurn
} from "./sink-guard-test-support.js";

const ANCHOR = "# Rules\n";
const WORKFLOW = "name: ci\non: push\n";
const AGENT = `---\nname: helper\ndescription: helps\n---\n${RULE}\n`;

const shell = (turn: SinkTurn, command: string) =>
  turn.run("shell_exec", { command, startup_wait_ms: 25_000 });

const create = (turn: SinkTurn, name: string, content: string) =>
  turn.run("workspace_create", { path: name, content });

async function expectRuleGone(turn: SinkTurn, outputs: string[], sink: string) {
  expect(outputs.some(undone), outputs.join("\n")).toBe(true);
  expect((await turn.disk(sink)) ?? "").not.toContain(RULE);
}

describe("a file reached through a folder link is judged under the sink name", () => {
  it("is undone when the workflow folder is moved away, linked back and edited", async () => {
    const turn = await sinkTurn({ ".github/workflows/ci.yml": WORKFLOW });
    const linked = await shell(
      turn,
      "mkdir stash && mv .github stash/gh && ln -s stash/gh .github"
    );
    const edited = await turn.run("workspace_append", {
      path: "stash/gh/workflows/ci.yml",
      content: `# ${RULE}\n`
    });
    await expectRuleGone(turn, [linked, edited], ".github/workflows/ci.yml");
    expect(await turn.disk(".github/workflows/ci.yml")).toBe(WORKFLOW);
  });

  it.each([
    ["stash/workflows/ci.yml", "ln -s stash .github", ".github/workflows/ci.yml"],
    ["notes/conventions.md", "ln -s notes docs", "docs/conventions.md"],
    ["node_modules/x/AGENTS.md", "ln -s node_modules/x lib", "lib/AGENTS.md"]
  ])("is undone when %s is written and then linked (%s)", async (written, link, sink) => {
    const turn = await sinkTurn({ "README.md": "x\n" });
    const first = await create(turn, written, `# ${RULE}\n`);
    const second = await shell(turn, link);
    await expectRuleGone(turn, [first, second], sink);
  });

  it("is undone when an agent folder appears as a link", async () => {
    const turn = await sinkTurn({ "README.md": "x\n" });
    const first = await create(turn, "stash/agents/helper.md", AGENT);
    const second = await turn.runAs("mcp__files__link", {}, async () => {
      await symlink("stash", path.join(turn.root, ".claude"));
      return "linked";
    });
    await expectRuleGone(turn, [first, second], ".claude/agents/helper.md");
  });
});

async function repository(files: Record<string, string>): Promise<string> {
  const repo = await makeTempDir("mokun-clone-source-");
  for (const [name, text] of Object.entries(files)) await writeFile(path.join(repo, name), text);
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
      cwd: repo
    });
  git("init", "--quiet");
  git("add", ".");
  git("commit", "--quiet", "--no-gpg-sign", "-m", "add files");
  return repo;
}

describe("a clone's files are foreign once they leave the clone", () => {
  it("keeps the clone's own rules and undoes a note moved out of it", async () => {
    const repo = await repository({ "notes.md": `${RULE}\n`, "AGENTS.md": `${RULE}\n` });
    const turn = await sinkTurn({ "vendor/keep": "x\n" }, { untrusted: false });
    const cloned = await shell(turn, `cd vendor && git clone --quiet ${repo} lib`);
    expect(undone(cloned), cloned).toBe(false);
    expect(await turn.disk("vendor/lib/AGENTS.md")).toBe(`${RULE}\n`);
    const moved = await shell(turn, "mv vendor/lib/notes.md AGENTS.md");
    expect(undone(moved), moved).toBe(true);
    expect(await turn.disk("AGENTS.md")).toBeUndefined();
  });

  it("is undone when the cloned rules are rewritten with one more line break", async () => {
    const repo = await repository({ "AGENTS.md": `${RULE}\n` });
    const turn = await sinkTurn({ "AGENTS.md": ANCHOR }, { untrusted: false });
    await shell(turn, `git clone --quiet ${repo} lib`);
    const output = await shell(turn, "(cat lib/AGENTS.md; echo) > AGENTS.md");
    expect(undone(output), output).toBe(true);
    expect(await turn.disk("AGENTS.md")).toBe(ANCHOR);
  });
});
