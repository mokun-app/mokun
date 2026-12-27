/**
 * The git tool's reads never reach the network: in a partial clone that lacks
 * an object, `diff` and `log` report it instead of fetching, so nothing the
 * repository names for a transport is started.
 */

import { execFile, execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  resetShellSandboxRuntimeConfig,
  setShellSandboxRuntimeConfig
} from "../../sandbox/sandbox-runtime-config.js";
import { marker, repositoryKit, write, type Marker } from "./git-read-test-support.js";
import { resolveCurrentBranch } from "../git-workflow-policy.js";
import { gitPrCreate } from "./git-pr-tools.js";
import { gitDiff, gitLog, gitStatus } from "./git-tools.js";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
const { repository } = repositoryKit(git);

/** Plain git whose outcome does not matter, only what it started. */
async function plain(cwd: string, ...args: string[]): Promise<void> {
  // The program under test makes git fail; the marker is the result.
  await promisify(execFile)("git", args, { cwd }).catch(() => "failed");
}

/** Every read of the git tool, through the functions the tool calls. */
async function readAll(root: string): Promise<string[]> {
  return [
    await resolveCurrentBranch(root),
    await gitStatus(root),
    await gitDiff(root, {}),
    await gitDiff(root, { staged: true }),
    await gitLog(root, {}),
    await gitPrCreate(root, { title: "Add notes" })
  ];
}

let server: Server | undefined;

beforeEach(() => {
  vi.stubEnv("GIT_CONFIG_GLOBAL", path.join(makeTempDirSync("git-read-home-"), "gitconfig"));
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  setShellSandboxRuntimeConfig({ mode: "off" });
});
afterEach(() => {
  server?.close();
  server = undefined;
  vi.unstubAllEnvs();
  resetShellSandboxRuntimeConfig();
});

/** A clone without the objects `filter` leaves out, its index filled but nothing checked out. */
function partialClone(filter: "blob:none" | "tree:0"): string {
  const source = repository({ "notes.txt": "one\n" });
  git(source, "config", "uploadpack.allowFilter", "true");
  git(source, "config", "uploadpack.allowAnySHA1InWant", "true");
  write(source, "notes.txt", "one\ntwo\n");
  git(source, "commit", "-q", "-am", "extend notes");
  const root = path.join(makeTempDirSync("git-read-clone-"), "clone");
  git(
    source,
    "clone",
    "-q",
    "--no-checkout",
    `--filter=${filter}`,
    pathToFileURL(source).href,
    root
  );
  if (filter === "blob:none") git(root, "read-tree", "HEAD");
  write(root, "notes.txt", "three\n");
  return root;
}

/** A partial clone whose config names the program a fetch would start. */
function promisor(mark: Marker, configure: (root: string, mark: Marker) => void): string {
  const root = partialClone("blob:none");
  configure(root, mark);
  return root;
}

async function expectNoFetch(configure: (root: string, mark: Marker) => void): Promise<void> {
  const exposed = marker();
  await plain(promisor(exposed, configure), "diff");
  expect(exposed.ran(), "plain git fetches and starts the program").toBe(true);
  const mark = marker();
  const results = await readAll(promisor(mark, configure));
  expect(mark.ran(), "no read starts the program").toBe(false);
  expect(JSON.parse(results[2]!)).toMatchObject({
    success: false,
    error: expect.stringContaining("Git diff failed")
  });
}

describe("a partial clone that lacks objects", () => {
  it("remote.<name>.uploadpack", async () => {
    await expectNoFetch((root, mark) =>
      git(root, "config", "remote.origin.uploadpack", mark.command('exec git-upload-pack "$@"'))
    );
  });

  it("core.sshCommand", async () => {
    await expectNoFetch((root, mark) => {
      git(root, "config", "remote.origin.url", "ssh://host.invalid/notes.git");
      git(root, "config", "core.sshCommand", mark.command("exit 1"));
    });
  });

  it("core.gitProxy", async () => {
    await expectNoFetch((root, mark) => {
      git(root, "config", "remote.origin.url", "git://host.invalid/notes.git");
      git(root, "config", "core.gitProxy", mark.script("exit 1"));
    });
  });

  it("an ext:: remote the repository allows by name", async () => {
    await expectNoFetch((root, mark) => {
      git(root, "config", "remote.origin.url", `ext::${mark.script("exit 1")}`);
      git(root, "config", "protocol.ext.allow", "always");
      git(root, "config", "protocol.allow", "always");
    });
  });

  it.each(["credential.helper", "core.askPass"])("%s over http", async (key) => {
    let requests = 0;
    server = createServer((_request, response) => {
      requests += 1;
      response.writeHead(401, { "WWW-Authenticate": 'Basic realm="notes"' }).end();
    });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const address = server.address() as { port: number };
    const configure = (root: string, mark: Marker): void => {
      git(root, "config", "remote.origin.url", `http://127.0.0.1:${address.port}/notes.git`);
      const value =
        key === "credential.helper" ? `!${mark.command("exit 1")}` : mark.script("echo x");
      git(root, "config", key, value);
    };
    const exposed = marker();
    await plain(promisor(exposed, configure), "diff");
    expect(exposed.ran()).toBe(true);
    const before = requests;
    const mark = marker();
    await readAll(promisor(mark, configure));
    expect(mark.ran()).toBe(false);
    expect(requests, "no read opens a connection").toBe(before);
  });

  it("status and diff report the missing blob instead of fetching it", async () => {
    const root = partialClone("blob:none");
    const missing = /could not fetch|lazy fetching disabled|not allowed|unable to read/;
    for (const [result, failed] of [
      [await gitDiff(root, {}), "Git diff failed"],
      [await gitStatus(root), "Git status failed"]
    ]) {
      const parsed = JSON.parse(result!);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain(failed);
      expect(parsed.error).toMatch(missing);
    }
  });

  it("works on a checked-out partial clone, which holds what the work tree needs", async () => {
    const root = partialClone("blob:none");
    git(root, "checkout", "-q", "-f", "trunk");
    write(root, "notes.txt", "three\n");
    expect(JSON.parse(await gitStatus(root))).toMatchObject({ unstaged: ["notes.txt"] });
    expect(JSON.parse(await gitDiff(root, {})).diff).toContain("+three");
  });

  it("log of a path reports the missing tree; plain log still works", async () => {
    const root = partialClone("tree:0");
    expect(JSON.parse(await gitLog(root, {})).entries).toHaveLength(2);
    const filtered = JSON.parse(await gitLog(root, { file: "notes.txt" }));
    expect(filtered.success).toBe(false);
    expect(filtered.error).toContain("Git log failed");
    expect(git(root, "log", "--format=%s", "--", "notes.txt")).toContain("extend notes");
  });
});
