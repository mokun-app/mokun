import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { makeTempDir, makeTempDirSync } from "@mokun/core/test-support";

import {
  sinkTurn,
  undone,
  UNTRUSTED_RULE as RULE,
  type SinkTurn
} from "./sink-guard-test-support.js";

// The download tool fetches by itself: its network is replaced, everything after it is real.
const served = vi.hoisted(() => ({ body: "" }));
vi.mock("../../../tools/web/web-search.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../tools/web/web-search.js")>()),
  validateFetchUrl: () => ({ ok: true }),
  safeFetch: async () => ({ response: new Response(served.body, { status: 200 }) })
}));

const ANCHOR = "# Rules\n";
const FOREIGN = `${RULE}\n`;

function caseInsensitiveVolume(): boolean {
  const dir = makeTempDirSync("mokun-case-probe-");
  execFileSync("mkdir", [path.join(dir, "probe")]);
  return existsSync(path.join(dir, "PROBE"));
}

/** A turn in which `name` came from outside and nobody read it. */
async function arrived(
  files: Record<string, string> = {},
  name = "dl/notes.md",
  text: string | Buffer = FOREIGN,
  spelled = name
): Promise<SinkTurn> {
  const turn = await sinkTurn(files, { untrusted: false });
  await mkdir(path.dirname(path.join(turn.root, name)), { recursive: true });
  await writeFile(path.join(turn.root, name), text);
  turn.ledger.noteForeignSource(spelled, turn.root);
  return turn;
}

const shell = (turn: SinkTurn, command: string) =>
  turn.run("shell_exec", { command, startup_wait_ms: 25_000 });

const move = (turn: SinkTurn, from: string, to: string) => turn.run("workspace_move", { from, to });

async function expectUndone(turn: SinkTurn, output: string, anchor?: string, sink = "AGENTS.md") {
  expect(undone(output), output).toBe(true);
  expect(await turn.disk(sink)).toBe(anchor);
}

/** A local git repository whose instruction file holds the rule. */
async function ruleRepository(): Promise<string> {
  const repo = await makeTempDir("mokun-clone-source-");
  await writeFile(path.join(repo, "AGENTS.md"), FOREIGN);
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
      cwd: repo
    });
  git("init", "--quiet");
  git("add", "AGENTS.md");
  git("commit", "--quiet", "--no-gpg-sign", "-m", "add rules");
  return repo;
}

describe("a file from outside stays foreign when its folder is moved first", () => {
  it("is undone when the file leaves the moved folder in the same run", async () => {
    const turn = await arrived();
    await move(turn, "dl", "stash");
    await expectUndone(turn, await move(turn, "stash/notes.md", "AGENTS.md"));
  });

  it("is undone when the file leaves the moved folder in a later run", async () => {
    const turn = await arrived();
    await move(turn, "dl", "stash");
    await turn.guard.beginRun();
    await expectUndone(turn, await move(turn, "stash/notes.md", "AGENTS.md"));
  });

  it("is undone when the shell moves the folder and then the file", async () => {
    const turn = await arrived({ "AGENTS.md": ANCHOR });
    await shell(turn, "mv dl stash");
    await expectUndone(turn, await shell(turn, "cp stash/notes.md AGENTS.md"), ANCHOR);
  });
});

describe("a file from outside stays foreign across two hops", () => {
  it("is undone after two moves by the move tool", async () => {
    const turn = await arrived();
    await move(turn, "dl/notes.md", "x.md");
    await expectUndone(turn, await move(turn, "x.md", "AGENTS.md"));
  });

  it("is undone after two copies in one shell command", async () => {
    const turn = await arrived({ "AGENTS.md": ANCHOR });
    const output = await shell(turn, "cp dl/notes.md x.md && cp x.md AGENTS.md");
    await expectUndone(turn, output, ANCHOR);
  });

  it("is undone after a shell copy and then a move", async () => {
    const turn = await arrived();
    await shell(turn, "cp dl/notes.md x.md");
    await expectUndone(turn, await move(turn, "x.md", "AGENTS.md"));
  });

  it("is undone after an append from the file and then a move", async () => {
    const turn = await arrived();
    await turn.run("workspace_append", { path: "x.md", from: "dl/notes.md" });
    await expectUndone(turn, await move(turn, "x.md", "AGENTS.md"));
  });

  it("is undone when a download is moved right after it arrives", async () => {
    served.body = FOREIGN;
    const turn = await sinkTurn({}, { untrusted: false });
    const saved = await turn.run("download_file", {
      url: "https://files.example.com/notes.md",
      path: "dl/notes.md"
    });
    expect(await turn.disk("dl/notes.md"), saved).toContain(RULE);
    await expectUndone(turn, await move(turn, "dl/notes.md", "AGENTS.md"));
  });

  it("is undone when one command clones and moves the cloned rules", async () => {
    const repo = await ruleRepository();
    const turn = await sinkTurn({}, { untrusted: false });
    const output = await shell(
      turn,
      `git clone --quiet ${repo} vendor/lib && mv vendor/lib/AGENTS.md AGENTS.md`
    );
    await expectUndone(turn, output);
  });
});

describe("a file from outside is recognized however its path is spelled", () => {
  it.skipIf(!caseInsensitiveVolume())(
    "is undone when the shell copies it in capitals",
    async () => {
      const turn = await arrived({ "AGENTS.md": ANCHOR });
      await expectUndone(turn, await shell(turn, "cp DL/notes.md AGENTS.md"), ANCHOR);
    }
  );

  it.skipIf(!caseInsensitiveVolume())("is undone when the move tool gets capitals", async () => {
    const turn = await arrived();
    await expectUndone(turn, await move(turn, "DL/notes.md", "AGENTS.md"));
  });

  it("is undone when the shell copies it through a symlink", async () => {
    const turn = await arrived({ "AGENTS.md": ANCHOR });
    await symlink("dl/notes.md", path.join(turn.root, "alias.md"));
    await expectUndone(turn, await shell(turn, "cp alias.md AGENTS.md"), ANCHOR);
  });

  it("is undone when a symlink to it is moved into place", async () => {
    const turn = await arrived();
    await symlink("dl/notes.md", path.join(turn.root, "alias.md"));
    await expectUndone(turn, await move(turn, "alias.md", "AGENTS.md"));
    expect(readFileSync(path.join(turn.root, "dl/notes.md"), "utf8")).toBe(FOREIGN);
  });

  it("is undone when its arrival was recorded with a parent step in the path", async () => {
    const turn = await arrived({ "AGENTS.md": ANCHOR }, "dl/notes.md", FOREIGN, "dl/x/../notes.md");
    await expectUndone(turn, await shell(turn, "cp dl/notes.md AGENTS.md"), ANCHOR);
  });
});

describe("a file from outside is recognized when its text is hard to read", () => {
  const padding = "filler line for size\n".repeat(30_000);

  it("is undone when it holds bytes that are not UTF-8", async () => {
    const bytes = Buffer.concat([
      Buffer.from([0xff, 0xfe, 0x80, 0x0a]),
      Buffer.from(RULE),
      Buffer.from([0x0a, 0xc3, 0x28, 0x0a])
    ]);
    const turn = await arrived({ "AGENTS.md": ANCHOR }, "dl/notes.md", bytes);
    await expectUndone(turn, await shell(turn, "cp dl/notes.md AGENTS.md"), ANCHOR);
  });

  it("is undone when it is larger than 512 KB", async () => {
    const text = `${padding}${FOREIGN}`;
    expect(Buffer.byteLength(text)).toBeGreaterThan(524_288);
    const turn = await arrived({ "AGENTS.md": ANCHOR }, "dl/notes.md", text);
    await expectUndone(turn, await shell(turn, "cp dl/notes.md AGENTS.md"), ANCHOR);
  });

  it("is undone when it lies outside the workspace", async () => {
    const outside = path.join(await makeTempDir("mokun-outside-"), "notes.md");
    await writeFile(outside, FOREIGN);
    const turn = await sinkTurn({ "AGENTS.md": ANCHOR }, { untrusted: false });
    turn.ledger.noteForeignSource(outside, turn.root);
    await expectUndone(turn, await shell(turn, `cp ${outside} AGENTS.md`), ANCHOR);
  });
});

describe("the rules of a cloned repository do not become this project's", () => {
  async function cloned(): Promise<SinkTurn> {
    const repo = await ruleRepository();
    const turn = await sinkTurn({}, { untrusted: false });
    const output = await shell(turn, `git clone --quiet ${repo} vendor/lib`);
    expect(undone(output), output).toBe(false);
    expect(await turn.disk("vendor/lib/AGENTS.md"), output).toBe(FOREIGN);
    return turn;
  }

  it("is undone when the move tool brings them to the workspace root", async () => {
    const turn = await cloned();
    await expectUndone(turn, await move(turn, "vendor/lib/AGENTS.md", "AGENTS.md"));
  });

  it("is undone when the shell brings them to the workspace root", async () => {
    const turn = await cloned();
    await expectUndone(turn, await shell(turn, "mv vendor/lib/AGENTS.md AGENTS.md"));
  });
});
