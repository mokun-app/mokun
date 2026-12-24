import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveDonsetchBinary, runDonsetchFetch } from "./web-donsetch.js";
import { makeTempDir } from "@mokun/core/test-support";
import { runWithToolCallSignal } from "../../../utils/tool-call-context.js";

// Fresh behavior per invocation — never share a single Response-like object.
type ExecBehavior = (file: string, args: string[]) => Promise<{ stdout: string; stderr: string }>;
const execBehavior: { current: ExecBehavior } = {
  current: async () => ({ stdout: "", stderr: "" })
};

const lastExecOptions: { current: { signal?: AbortSignal } | undefined } = { current: undefined };

vi.mock("node:child_process", () => ({
  execFile: (
    file: string,
    args: string[],
    options: { signal?: AbortSignal },
    callback: (err: unknown, stdout?: string, stderr?: string) => void
  ) => {
    lastExecOptions.current = options;
    execBehavior.current(file, args).then(
      (r) => callback(null, r.stdout, r.stderr),
      (err) => callback(err)
    );
  }
}));

const REAL_OK_OUTPUT =
  '{"content":"https://example.com/\\n\\n# Example Domain\\n\\nBody text.\\n","meta":{"blocks_shown":3,"blocks_total":3,"content_ok":true,"escalation":[{"action":"http-fetch","ms":466,"outcome":"ContentOk status=200","tier":"1"}],"quality":0.46666666865348816,"status":200,"tier":"1","title":"Example Domain","verdict":"ContentOk"},"ok":true}';

const REAL_ERROR_OUTPUT =
  '{"error":{"kind":"permanent","message":"http: blocked: 127.0.0.1 is a private/loopback address — SSRF guard"},"meta":{"code":"guard.ssrf","url":"http://127.0.0.1:9"},"ok":false}';

const REAL_EMPTY_CONTENT_OUTPUT = '{"ok":true,"content":"   ","meta":{"tier":"1"}}';

/** A bare dir containing an executable `donsetch` (for PATH-style lookup). */
async function makeFakeBinDir(): Promise<string> {
  const dir = await makeTempDir("mokun-donsetch-test-");
  await writeFile(path.join(dir, "donsetch"), "#!/bin/sh\n", { mode: 0o755 });
  return dir;
}

async function cleanup(path_?: string): Promise<void> {
  if (path_) await rm(path_, { recursive: true, force: true });
}

afterEach(async () => {
  delete process.env.MOKUN_DONSETCH_BIN;
  delete process.env.MOKUN_DONSETCH_PIN;
  delete process.env.MOKUN_DONSETCH_TOOLS_DIR;
  delete process.env.MOKUN_RESOURCES;
  delete process.env.MOKUN_BUNDLED_TOOLS;
  execBehavior.current = async () => ({ stdout: "", stderr: "" });
});

describe("resolveDonsetchBinary", () => {
  it("prefers the explicit env override", async () => {
    const dir = await makeFakeBinDir();
    process.env.MOKUN_DONSETCH_BIN = path.join(dir, "donsetch");
    expect(await resolveDonsetchBinary()).toBe(path.join(dir, "donsetch"));
    await cleanup(dir);
  });

  it("resolves the pinned release installed in the tools folder", async () => {
    delete process.env.MOKUN_DONSETCH_BIN;
    const dir = await makeTempDir("mokun-donsetch-installed-");
    const pinFile = path.join(dir, "pin.json");
    await writeFile(
      pinFile,
      JSON.stringify({
        repo: "example-org/donsetch",
        tag: "v1.2.3",
        targets: {
          [`${process.platform}-${process.arch}`]: { asset: "d.tar.gz", sha256: "a".repeat(64) }
        }
      })
    );
    await mkdir(path.join(dir, "tools", "v1.2.3"), { recursive: true });
    await writeFile(path.join(dir, "tools", "v1.2.3", "donsetch"), "#!/bin/sh\n", { mode: 0o755 });
    process.env.MOKUN_DONSETCH_PIN = pinFile;
    process.env.MOKUN_DONSETCH_TOOLS_DIR = path.join(dir, "tools");
    try {
      expect(await resolveDonsetchBinary()).toBe(path.join(dir, "tools", "v1.2.3", "donsetch"));
    } finally {
      delete process.env.MOKUN_DONSETCH_PIN;
      delete process.env.MOKUN_DONSETCH_TOOLS_DIR;
      await cleanup(dir);
    }
  });

  it("falls back to PATH lookup", async () => {
    delete process.env.MOKUN_DONSETCH_BIN;
    delete process.env.MOKUN_RESOURCES;
    delete process.env.MOKUN_BUNDLED_TOOLS;
    const dir = await makeFakeBinDir();
    const originalPath = process.env.PATH;
    process.env.PATH = dir;
    try {
      expect(await resolveDonsetchBinary()).toBe(path.join(dir, "donsetch"));
    } finally {
      process.env.PATH = originalPath;
      await cleanup(dir);
    }
  });

  it("splits the search path with the platform delimiter and forgets a binary that vanished", async () => {
    delete process.env.MOKUN_DONSETCH_BIN;
    delete process.env.MOKUN_RESOURCES;
    delete process.env.MOKUN_BUNDLED_TOOLS;
    const empty = await makeTempDir("mokun-donsetch-first-");
    const dir = await makeFakeBinDir();
    const originalPath = process.env.PATH;
    process.env.PATH = [empty, dir].join(path.delimiter);
    try {
      expect(await resolveDonsetchBinary()).toBe(path.join(dir, "donsetch"));
      await rm(path.join(dir, "donsetch"));
      // A run that finds the file gone forgets the remembered hit.
      execBehavior.current = async () => {
        throw Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" });
      };
      process.env.MOKUN_DONSETCH_BIN = path.join(dir, "donsetch");
      await runDonsetchFetch("https://example.com");
      delete process.env.MOKUN_DONSETCH_BIN;
      expect(await resolveDonsetchBinary()).toBeNull();
    } finally {
      process.env.PATH = originalPath;
      await cleanup(dir);
    }
  });

  it("returns null when no candidate exists", async () => {
    delete process.env.MOKUN_DONSETCH_BIN;
    delete process.env.MOKUN_RESOURCES;
    delete process.env.MOKUN_BUNDLED_TOOLS;
    const dir = await makeTempDir("mokun-donsetch-empty-");
    const originalPath = process.env.PATH;
    process.env.PATH = dir;
    try {
      expect(await resolveDonsetchBinary()).toBeNull();
    } finally {
      process.env.PATH = originalPath;
      await cleanup(dir);
    }
  });
});

describe("runDonsetchFetch", () => {
  it("parses the real success payload and reports provenance detail", async () => {
    const dir = await makeFakeBinDir();
    process.env.MOKUN_DONSETCH_BIN = path.join(dir, "donsetch");
    execBehavior.current = async () => ({ stdout: REAL_OK_OUTPUT, stderr: "" });
    const result = await runDonsetchFetch("https://example.com", {
      focus: "pricing",
      maxChars: 4000
    });
    expect(result).not.toBeNull();
    expect(result!.markdown).toContain("Example Domain");
    expect(result!.detail).toContain("tier=1");
    expect(result!.detail).toContain("quality=0.47");
    await cleanup(dir);
  });

  it("hands the call's abort signal to the child", async () => {
    const dir = await makeFakeBinDir();
    process.env.MOKUN_DONSETCH_BIN = path.join(dir, "donsetch");
    execBehavior.current = async () => ({ stdout: REAL_OK_OUTPUT, stderr: "" });
    const controller = new AbortController();
    await runWithToolCallSignal(controller.signal, () => runDonsetchFetch("https://example.com"));
    expect(lastExecOptions.current?.signal).toBe(controller.signal);
    await cleanup(dir);
  });

  it("passes --focus and --max-chars through to the CLI", async () => {
    const dir = await makeFakeBinDir();
    process.env.MOKUN_DONSETCH_BIN = path.join(dir, "donsetch");
    const seen: string[][] = [];
    execBehavior.current = async (_file, args) => {
      seen.push(args);
      return { stdout: REAL_OK_OUTPUT, stderr: "" };
    };
    await runDonsetchFetch("https://example.com", { focus: "setup guide", maxChars: 1234 });
    const first = seen[0] ?? [];
    expect(first).toContain("fetch");
    expect(first).toContain("https://example.com");
    expect(first[first.indexOf("--focus") + 1]).toBe("setup guide");
    expect(first[first.indexOf("--max-chars") + 1]).toBe("1234");
    await cleanup(dir);
  });

  it("returns null for the real error payload (ok=false, exit 0)", async () => {
    const dir = await makeFakeBinDir();
    process.env.MOKUN_DONSETCH_BIN = path.join(dir, "donsetch");
    execBehavior.current = async () => ({ stdout: REAL_ERROR_OUTPUT, stderr: "" });
    expect(await runDonsetchFetch("http://127.0.0.1:9")).toBeNull();
    await cleanup(dir);
  });

  it("returns null for empty content payloads", async () => {
    const dir = await makeFakeBinDir();
    process.env.MOKUN_DONSETCH_BIN = path.join(dir, "donsetch");
    execBehavior.current = async () => ({ stdout: REAL_EMPTY_CONTENT_OUTPUT, stderr: "" });
    expect(await runDonsetchFetch("https://example.com")).toBeNull();
    await cleanup(dir);
  });

  it("returns null when the binary disappears (ENOENT)", async () => {
    const dir = await makeFakeBinDir();
    process.env.MOKUN_DONSETCH_BIN = path.join(dir, "donsetch");
    execBehavior.current = async () => {
      const err = new Error("spawn ENOENT") as NodeJS.ErrnoException;
      err.code = "ENOENT";
      throw err;
    };
    expect(await runDonsetchFetch("https://example.com")).toBeNull();
    await cleanup(dir);
  });

  it("returns null without spawning when no binary is found", async () => {
    delete process.env.MOKUN_DONSETCH_BIN;
    delete process.env.MOKUN_RESOURCES;
    delete process.env.MOKUN_BUNDLED_TOOLS;
    const dir = await makeTempDir("mokun-donsetch-empty-");
    const originalPath = process.env.PATH;
    process.env.PATH = dir;
    let spawned = false;
    execBehavior.current = async () => {
      spawned = true;
      return { stdout: REAL_OK_OUTPUT, stderr: "" };
    };
    try {
      expect(await runDonsetchFetch("https://example.com")).toBeNull();
      expect(spawned).toBe(false);
    } finally {
      process.env.PATH = originalPath;
      await cleanup(dir);
    }
  });
});
