import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { runDonsetchSearch } from "./web-donsetch-search.js";
import { makeTempDir } from "@mokun/core/test-support";

/** Write the stubbed donsetch binary into a real temp dir (cleaned up below). */
async function makeFakeDonsetchDir(): Promise<string> {
  const dir = await makeTempDir("mokun-donsetch-search-");
  await writeFile(join(dir, "donsetch"), "#!/bin/sh\n", { mode: 0o755 });
  return dir;
}

type ExecBehavior = (file: string, args: string[]) => Promise<{ stdout: string; stderr: string }>;
const execBehavior: { current: ExecBehavior } = {
  current: async () => ({ stdout: "", stderr: "" })
};

vi.mock("node:child_process", () => ({
  execFile: (
    file: string,
    args: string[],
    _options: unknown,
    callback: (err: unknown, stdout?: string, stderr?: string) => void
  ) => {
    execBehavior.current(file, args).then(
      (r) => callback(null, r.stdout, r.stderr),
      (err) => callback(err)
    );
  }
}));

const REAL_SEARCH_OUTPUT = JSON.stringify({
  intent: "Web",
  weak: false,
  cached: false,
  elapsed_ms: 3210,
  provider: null,
  rerank: "on",
  results: [
    {
      title: "Rust Async Book",
      url: "https://rust-lang.github.io/async-book/",
      snippet: "Welcome to an introduction to asynchronous programming in Rust.",
      score: 0.91,
      consensus: 3,
      engines: ["google", "bing", "duckduckgo"]
    },
    {
      title: "",
      url: "https://example.com/no-title",
      snippet: 42,
      score: 0.3,
      consensus: 1,
      engines: ["google"]
    }
  ],
  engines: [{ engine: "google", status: "ok", hits: 8, ms: 640, egress: "direct" }]
});

const tempDirs: string[] = [];

afterEach(async () => {
  delete process.env.MOKUN_DONSETCH_BIN;
  delete process.env.MOKUN_BUNDLED_TOOLS;
  execBehavior.current = async () => ({ stdout: "", stderr: "" });
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe("runDonsetchSearch", () => {
  it("parses the real search payload into SearchResult rows", async () => {
    const dir = await makeFakeDonsetchDir();
    tempDirs.push(dir);
    process.env.MOKUN_DONSETCH_BIN = `${dir}/donsetch`;
    execBehavior.current = async () => ({ stdout: REAL_SEARCH_OUTPUT, stderr: "" });

    const results = await runDonsetchSearch("rust async book", 7);
    expect(results).not.toBeNull();
    expect(results!.length).toBe(2);
    expect(results![0]).toMatchObject({
      title: "Rust Async Book",
      url: "https://rust-lang.github.io/async-book/",
      snippet: "Welcome to an introduction to asynchronous programming in Rust.",
      source: "web"
    });
    // Malformed row degrades to a usable entry, never a crash.
    expect(results![1]!.title).toBe("https://example.com/no-title");
    expect(results![1]!.snippet).toBe("");
  });

  it("passes --max-results and --json to the CLI", async () => {
    const dir = await makeFakeDonsetchDir();
    tempDirs.push(dir);
    process.env.MOKUN_DONSETCH_BIN = `${dir}/donsetch`;
    const seen: string[][] = [];
    execBehavior.current = async (_file, args) => {
      seen.push(args);
      return { stdout: REAL_SEARCH_OUTPUT, stderr: "" };
    };

    await runDonsetchSearch("query", 5);
    const first = seen[0] ?? [];
    expect(first).toContain("search");
    expect(first).toContain("query");
    expect(first[first.indexOf("--max-results") + 1]).toBe("5");
    expect(first).toContain("--json");
  });

  it("clamps maxResults to the donsetch ceiling (12)", async () => {
    const dir = await makeFakeDonsetchDir();
    tempDirs.push(dir);
    process.env.MOKUN_DONSETCH_BIN = `${dir}/donsetch`;
    const seen: string[][] = [];
    execBehavior.current = async (_file, args) => {
      seen.push(args);
      return { stdout: REAL_SEARCH_OUTPUT, stderr: "" };
    };

    await runDonsetchSearch("query", 50);
    expect(seen[0]![seen[0]!.indexOf("--max-results") + 1]).toBe("12");
  });

  it("returns null on exec failure (falls through to the next backend)", async () => {
    const dir = await makeFakeDonsetchDir();
    tempDirs.push(dir);
    process.env.MOKUN_DONSETCH_BIN = `${dir}/donsetch`;
    execBehavior.current = async () => {
      throw new Error("spawn failed");
    };
    expect(await runDonsetchSearch("query", 7)).toBeNull();
  });

  it("returns null for malformed JSON", async () => {
    const dir = await makeFakeDonsetchDir();
    tempDirs.push(dir);
    process.env.MOKUN_DONSETCH_BIN = `${dir}/donsetch`;
    execBehavior.current = async () => ({ stdout: "not json at all", stderr: "" });
    expect(await runDonsetchSearch("query", 7)).toBeNull();
  });

  it("returns null without spawning when no binary exists", async () => {
    delete process.env.MOKUN_DONSETCH_BIN;
    delete process.env.MOKUN_BUNDLED_TOOLS;
    let spawned = false;
    execBehavior.current = async () => {
      spawned = true;
      return { stdout: REAL_SEARCH_OUTPUT, stderr: "" };
    };
    expect(await runDonsetchSearch("query", 7)).toBeNull();
    expect(spawned).toBe(false);
  });
});
