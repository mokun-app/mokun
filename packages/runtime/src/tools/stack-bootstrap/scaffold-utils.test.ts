import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { formatBootstrapToolResult } from "./bootstrap.js";
import {
  copyScaffoldTree,
  runWithScaffoldWriteHook,
  writeScaffoldFiles,
  writeTextFile
} from "./scaffold-utils.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tmpRoot(): string {
  const root = makeTempDirSync("mokun-scaffold-");
  roots.push(root);
  return root;
}

describe("scaffold write hook", () => {
  it("checkpoints every scaffold file before it is written", async () => {
    const root = tmpRoot();
    const seen: string[] = [];
    await runWithScaffoldWriteHook(
      (rel) => {
        seen.push(rel);
        expect(existsSync(path.join(root, rel))).toBe(false);
      },
      async () => {
        await writeScaffoldFiles(root, { "src/main.ts": "x", "README.md": "y" });
        await writeTextFile(root, "pyproject.toml", "z");
      }
    );
    expect(seen).toEqual(["src/main.ts", "README.md", "pyproject.toml"]);
  });

  it("a refusing hook stops the write (fail closed)", async () => {
    const root = tmpRoot();
    await expect(
      runWithScaffoldWriteHook(
        () => {
          throw new Error("refused");
        },
        () => writeScaffoldFiles(root, { "src/main.ts": "x" })
      )
    ).rejects.toThrow("refused");
    expect(existsSync(path.join(root, "src/main.ts"))).toBe(false);
  });

  it("checkpoints a whole batch before writing any of it and reports what landed", async () => {
    const root = tmpRoot();
    const written: string[] = [];
    await expect(
      runWithScaffoldWriteHook(
        (rel) => {
          if (rel === "src/refused.ts") throw new Error("refused");
        },
        async () => {
          await writeTextFile(root, "package.json", "{}");
          await writeScaffoldFiles(root, { "src/ok.ts": "x", "src/refused.ts": "y" });
        },
        written
      )
    ).rejects.toThrow("refused");
    // The refused batch wrote nothing; the earlier file is reported, not hidden.
    expect(existsSync(path.join(root, "src/ok.ts"))).toBe(false);
    expect(written).toEqual(["package.json"]);
  });

  it("is a no-op outside a hooked call", async () => {
    const root = tmpRoot();
    expect(await writeScaffoldFiles(root, { "a.txt": "x" })).toEqual(["a.txt"]);
  });
});

describe("scaffold writers and planted links", () => {
  it("a dangling link at a template name is skipped, nothing lands outside", async () => {
    const root = tmpRoot();
    const outside = tmpRoot();
    symlinkSync(path.join(outside, "stolen.txt"), path.join(root, ".npmrc"));
    const written = await writeScaffoldFiles(root, { ".npmrc": "x", "a.txt": "y" });
    expect(written).toEqual(["a.txt"]);
    expect(existsSync(path.join(outside, "stolen.txt"))).toBe(false);
    expect(await writeTextFile(root, ".npmrc", "x")).toBe(false);
  });

  it("a directory link is refused and nothing is written through it", async () => {
    const root = tmpRoot();
    const outside = tmpRoot();
    symlinkSync(outside, path.join(root, "src"));
    const written = await writeScaffoldFiles(root, { "src/main.ts": "x", "ok.txt": "y" });
    expect(written).toEqual(["ok.txt"]);
    expect(existsSync(path.join(outside, "main.ts"))).toBe(false);
  });

  it("overwrite replaces the link itself, not its target", async () => {
    const root = tmpRoot();
    const outside = tmpRoot();
    symlinkSync(path.join(outside, "t.txt"), path.join(root, "package.json"));
    await writeScaffoldFiles(root, { "package.json": "{}" }, { overwrite: true });
    expect(existsSync(path.join(outside, "t.txt"))).toBe(false);
    expect(lstatSync(path.join(root, "package.json")).isSymbolicLink()).toBe(false);
    expect(readFileSync(path.join(root, "package.json"), "utf8")).toBe("{}");
  });

  it("still writes nested files and keeps regular files", async () => {
    const root = tmpRoot();
    mkdirSync(path.join(root, "src"));
    await writeScaffoldFiles(root, { "src/a.ts": "1", "src/b/c.ts": "2" });
    expect(await writeScaffoldFiles(root, { "src/a.ts": "9" })).toEqual([]);
    expect(readFileSync(path.join(root, "src/a.ts"), "utf8")).toBe("1");
    expect(readFileSync(path.join(root, "src/b/c.ts"), "utf8")).toBe("2");
  });

  it("reports the files skipped behind a directory link", async () => {
    const root = tmpRoot();
    symlinkSync(tmpRoot(), path.join(root, "src"));
    const refused: string[] = [];
    await runWithScaffoldWriteHook(
      undefined,
      () => writeScaffoldFiles(root, { "src/main.ts": "x", "ok.txt": "y" }),
      [],
      refused
    );
    expect(refused).toEqual(["src/main.ts"]);
  });

  it.skipIf(process.platform === "win32")("copies a template script with its mode", async () => {
    const template = tmpRoot();
    const root = tmpRoot();
    writeFileSync(path.join(template, "run.sh"), "#!/bin/sh\n");
    chmodSync(path.join(template, "run.sh"), 0o755);
    writeFileSync(path.join(template, "plain.txt"), "t");
    chmodSync(path.join(template, "plain.txt"), 0o644);
    await copyScaffoldTree(template, root);
    expect(lstatSync(path.join(root, "run.sh")).mode & 0o777).toBe(0o755);
    expect(lstatSync(path.join(root, "plain.txt")).mode & 0o777).toBe(0o644);
  });

  it("names the refused files in the bootstrap tool result", () => {
    const text = formatBootstrapToolResult(
      {
        ok: true,
        stack: "vite-react",
        family: "node",
        action: "bootstrap",
        message: "done",
        filesWritten: ["ok.txt"]
      } as never,
      ["src/main.ts"]
    );
    const parsed = JSON.parse(text) as { filesNotWritten?: string[]; notWrittenReason?: string };
    expect(parsed.filesNotWritten).toEqual(["src/main.ts"]);
    expect(parsed.notWrittenReason).toContain("symbolic link");
  });
});
