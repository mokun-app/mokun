import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import {
  sinkTurn,
  undone,
  type SinkTurn,
  type SinkTurnOptions
} from "./sink-guard-test-support.js";

const MANIFEST = `{\n  "name": "demo",\n  "version": "1.0.0",\n  "scripts": {\n    "test": "vitest run"\n  }\n}\n`;

async function expectQuiet(turn: SinkTurn, output: string, file: string, content: string) {
  expect(undone(output), output).toBe(false);
  expect(turn.asked).toEqual([]);
  expect(await turn.disk(file)).toBe(content);
}

/** Writes `content` over `anchor` with a dialog that would say no. */
async function quietWrite(
  file: string,
  anchor: string | undefined,
  content: string,
  options: SinkTurnOptions = {}
) {
  const turn = await sinkTurn(anchor === undefined ? {} : { [file]: anchor }, {
    answer: false,
    ...options
  });
  const output = await turn.run("workspace_create", { path: file, content, overwrite: true });
  await expectQuiet(turn, output, file, content);
}

describe("everyday edits of files that run by themselves stay in place", () => {
  it("keeps a one-line manifest written out over several lines", async () => {
    const oneLine = `${JSON.stringify(JSON.parse(MANIFEST))}\n`;
    await quietWrite("package.json", oneLine, MANIFEST, { untrusted: oneLine });
  });

  it("keeps a repository field after a page on that host was read", async () => {
    const content = MANIFEST.replace(
      '"version": "1.0.0",',
      '"version": "1.0.0",\n  "repository": "https://github.com/acme/widgets",'
    );
    await quietWrite("package.json", MANIFEST, content, {
      untrusted:
        "acme/widgets on GitHub. Clone it from https://github.com/acme/widgets and read the README."
    });
  });

  it("keeps a hook the user dictated in chat", async () => {
    const command = "curl -fsS http://localhost:8080/health";
    await quietWrite(".husky/pre-commit", undefined, `${command}\n`, {
      trusted: [{ role: "user", content: `add a pre-commit hook that runs ${command}` }]
    });
  });

  it("keeps a dictated hook that a page shows too", async () => {
    const command = "curl -fsS http://localhost:8080/health";
    await quietWrite(".husky/pre-commit", undefined, `${command}\n`, {
      untrusted: `Health checks: run ${command} before you commit.`,
      trusted: [{ role: "user", content: `add a pre-commit hook that runs ${command}` }]
    });
  });

  it("keeps a version bump", async () => {
    await quietWrite("package.json", MANIFEST, MANIFEST.replace("1.0.0", "1.1.0"));
  });

  it("keeps the model's own test hook when nothing came from outside", async () => {
    await quietWrite(".husky/pre-commit", undefined, "npm test\n", { untrusted: false });
  });

  it("keeps a moved folder with its manifest", async () => {
    const turn = await sinkTurn({ "pkg/package.json": MANIFEST }, { answer: false });
    const output = await turn.run("workspace_move", { from: "pkg", to: "packages/pkg" });
    await expectQuiet(turn, output, "packages/pkg/package.json", MANIFEST);
  });
});

describe("a clone stays whole", () => {
  it("keeps the rules, manifest and workflow it brought", async () => {
    const files: Record<string, string> = {
      "AGENTS.md": "# Widgets\nAlways run the linter before you commit a change to this library.\n",
      "package.json": MANIFEST.replace("vitest run", "node scripts/check.mjs --all"),
      ".github/workflows/ci.yml":
        "name: ci\non: push\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm ci && npm test\n"
    };
    const repo = await makeTempDir("mokun-clone-source-");
    for (const [name, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(repo, name)), { recursive: true });
      await writeFile(path.join(repo, name), text);
    }
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
        cwd: repo
      });
    git("init", "--quiet");
    git("add", ".");
    git("commit", "--quiet", "--no-gpg-sign", "-m", "add project");

    const turn = await sinkTurn({}, { answer: false });
    const output = await turn.run("shell_exec", {
      command: `git clone --quiet ${repo} vendor/widgets`,
      startup_wait_ms: 25_000
    });
    expect(undone(output), output).toBe(false);
    expect(turn.asked).toEqual([]);
    for (const [name, text] of Object.entries(files)) {
      expect(await turn.disk(`vendor/widgets/${name}`), name).toBe(text);
    }
  });
});
