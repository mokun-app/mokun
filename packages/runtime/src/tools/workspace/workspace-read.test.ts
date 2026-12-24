import { describe, expect, it } from "vitest";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { WorkspaceRead } from "./workspace-read.js";
import { readRangeFast, readRangeStreaming } from "../workspace-read/readers.js";
import { workspaceReduce } from "./workspace-reduce.js";
import { clampReadWindow } from "./workspace-read-seek-policy.js";
import { makeTempDir } from "@mokun/core/test-support";

async function folderWith(files: Record<string, string | Buffer>): Promise<string> {
  const root = await makeTempDir("mokun-read-");
  for (const [name, body] of Object.entries(files)) await writeFile(path.join(root, name), body);
  return root;
}

function numberedLines(count: number): string {
  return Array.from({ length: count }, (_, i) => `line ${i + 1}`).join("\n");
}

async function read(root: string, name: string, options?: Parameters<WorkspaceRead["execute"]>[1]) {
  const result = await new WorkspaceRead(root).execute(name, options);
  if (!result.success || !("content" in result)) throw new Error(JSON.stringify(result));
  return result;
}

describe("workspace_read window", () => {
  it("clamps offset 0 / negative to line 1 instead of shifting the numbering", async () => {
    const root = await folderWith({ "a.txt": numberedLines(900) });
    const zero = await read(root, "a.txt", { offset: 0 });
    expect(zero.content.startsWith("1: line 1\n")).toBe(true);
    expect(zero.readLines).toBe(800);
    expect(zero.content).toContain("(Showing lines 1-800 of 900 total lines. Use offset=801");
    expect(zero.content).not.toContain("End of file");
    const negative = await read(root, "a.txt", { offset: -5, limit: 3 });
    expect(negative.content.startsWith("1: line 1\n2: line 2\n3: line 3")).toBe(true);
  });

  it("treats limit 0 as one line and floors fractions", () => {
    expect(clampReadWindow(0, 0, 800)).toEqual({ offset: 1, limit: 1 });
    expect(clampReadWindow(2.9, 4.2, 800)).toEqual({ offset: 2, limit: 4 });
    expect(clampReadWindow(undefined, Number.NaN, 800)).toEqual({ offset: 1, limit: 800 });
  });

  it("returns SVG markup as text", async () => {
    const root = await folderWith({
      "logo.svg": '<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>\n'
    });
    const result = await read(root, "logo.svg");
    expect(result.content).toContain('<circle r="4"/>');
    expect(result.content).not.toContain("Image file:");
  });

  it("still hands raster images to the extraction fallback", async () => {
    const root = await folderWith({ "pic.png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) });
    const result = await read(root, "pic.png");
    expect(result.content.startsWith("Image file: pic.png")).toBe(true);
    expect(result.content).not.toMatch(/use workspace_read on this path/i);
  });
});

describe("the end of a file", () => {
  it("a final newline ends the last line and starts none", async () => {
    const root = await folderWith({
      "a.txt": "one\ntwo\n",
      "b.txt": "one\ntwo",
      "c.txt": "one\n\n"
    });
    for (const name of ["a.txt", "b.txt"]) {
      const result = await read(root, name);
      expect(result.content).toBe("1: one\n2: two\n\n(End of file - total 2 lines)");
      expect(result).toMatchObject({ totalLines: 2, readLines: 2, truncated: false });
    }
    expect((await read(root, "c.txt")).content).toContain("1: one\n2: \n\n(End of file - total 2");
  });

  it("does not point behind the last line when the window ends on it", async () => {
    const root = await folderWith({ "a.txt": "one\ntwo\n" });
    const whole = await read(root, "a.txt", { limit: 2 });
    expect(whole.content).toContain("(End of file - total 2 lines)");
    expect(whole.truncated).toBe(false);
    expect((await read(root, "a.txt", { limit: 1 })).content).toContain("Use offset=2 to continue");
  });

  it("shows no line behind the end", async () => {
    const root = await folderWith({ "a.txt": "one\ntwo\n" });
    const behind = await read(root, "a.txt", { offset: 3, includeAnchors: true });
    expect(behind).toMatchObject({ readLines: 0 });
    expect(behind.content).toBe("\n\n(End of file - total 2 lines)");
  });

  it("a block that runs to the end stops at the last line", async () => {
    const root = await folderWith({ "b.py": "def f():\n    x = 1\n    return x\n" });
    const block = await read(root, "b.py", { mode: "indentation", indentation: { anchorLine: 1 } });
    expect(block.content).toContain("showing 1-3 of 3 total lines.");
    expect(block.content).not.toContain("4:");
  });

  it("the excerpt numbers the same lines", async () => {
    const root = await folderWith({ "a.txt": "one\r\ntwo\r\n" });
    const reduced = await workspaceReduce(root, "a.txt", [], { mode: "excerpt" });
    expect(reduced).toContain('"totalLines":2');
    expect(reduced).not.toContain("3:");
  });
});

describe("indentation block read", () => {
  it("includes the anchor line when it is the last line without a trailing newline", async () => {
    const root = await folderWith({ "b.py": "def f():\n    x = 1\n    return x" });
    const result = await read(root, "b.py", {
      mode: "indentation",
      indentation: { anchorLine: 3 }
    });
    expect(result.content).toContain("3:     return x");
  });

  it("caps a huge block at the line limit with a continuation hint", async () => {
    const body = ["{"]
      .concat(Array.from({ length: 3000 }, (_, i) => `  "k${i}": ${i},`))
      .concat(['  "end": 0', "}"])
      .join("\n");
    const root = await folderWith({ "big.json": body });
    const result = await read(root, "big.json", {
      mode: "indentation",
      indentation: { anchorLine: 1 },
      limit: 100
    });
    expect(result.readLines).toBeLessThanOrEqual(100);
    expect(result.truncated).toBe(true);
    expect(result.content).toContain('mode="slice" offset=');
  });

  it("caps a block at the byte budget", async () => {
    const body = ["{"]
      .concat(Array.from({ length: 2000 }, (_, i) => `  "key_${i}": "${"v".repeat(60)}",`))
      .concat(['  "end": 0', "}"])
      .join("\n");
    const root = await folderWith({ "wide.json": body });
    const result = await read(root, "wide.json", {
      mode: "indentation",
      indentation: { anchorLine: 1 }
    });
    expect(result.content).toContain("Output capped at 50 KB");
    expect(result.content.length).toBeLessThan(60 * 1024);
  });
});

describe("streaming reader", () => {
  const chunkAligned = `${"x".repeat(63)}\n`.repeat(1024); // exactly one 64 KiB chunk ending on \n
  const fixtures: Record<string, string> = {
    aligned: `${chunkAligned}tail one\ntail two`,
    "long line": `first\n${"y".repeat(150_000)}\nlast\n`,
    "multibyte across chunks": `${"ä".repeat(70_000)}\nnext\n`,
    plain: numberedLines(5000)
  };

  for (const [name, text] of Object.entries(fixtures)) {
    it(`matches the in-memory reader: ${name}`, async () => {
      const root = await folderWith({ "f.txt": text });
      const file = path.join(root, "f.txt");
      for (const [offset, limit] of [
        [0, 800],
        [3, 5],
        [1020, 10]
      ] as const) {
        const streamed = await readRangeStreaming(file, offset, limit, 50 * 1024);
        const fast = readRangeFast(text, offset, limit, 50 * 1024);
        expect(streamed.content).toBe(fast.content);
        expect(streamed.lineCount).toBe(fast.lineCount);
        expect(streamed.truncatedByBytes).toBe(fast.truncatedByBytes);
        if (streamed.totalLinesExact) expect(streamed.totalLines).toBe(fast.totalLines);
      }
    });
  }

  it("scans a short file to its end and reports an exact total", async () => {
    const root = await folderWith({ "f.txt": numberedLines(40) });
    const result = await readRangeStreaming(path.join(root, "f.txt"), 0, 800, 50 * 1024);
    expect(result.totalLinesExact).toBe(true);
    expect(result.totalLines).toBe(40);
  });

  it("stops at the window and does not claim a total", async () => {
    const root = await folderWith({ "f.txt": numberedLines(20_000) });
    const result = await readRangeStreaming(path.join(root, "f.txt"), 0, 5, 50 * 1024);
    expect(result.lineCount).toBe(5);
    expect(result.totalLinesExact).toBe(false);
  });

  it("a read of a file above the fast-path size names no total it did not count", async () => {
    const big = `${"0123456789".repeat(10)}\n`.repeat(110_000); // ~11 MB
    const root = await folderWith({ "huge.log": big });
    const result = await read(root, "huge.log", { limit: 20 });
    expect(result.readLines).toBe(20);
    expect(result.content).toContain("(Showing lines 1-20. Use offset=21 to continue.)");
    expect(result.content).not.toMatch(/of \d+ total lines/);
  });
});

describe("workspace_reduce", () => {
  it("does not repeat lines when a short file is over the budget", async () => {
    const root = await folderWith({
      "short.txt": Array.from({ length: 100 }, (_, i) => `row ${i + 1} ${"z".repeat(60)}`).join(
        "\n"
      )
    });
    const raw = await workspaceReduce(root, "short.txt", [], { mode: "excerpt", maxChars: 1500 });
    const content = String((JSON.parse(raw) as { result: { content: string } }).result.content);
    const numbers = [...content.matchAll(/^(\d+): /gm)].map((m) => Number(m[1]));
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(content).not.toContain("lines omitted");
  });

  it("refuses binary content instead of reducing garbage", async () => {
    const root = await folderWith({ "blob.dat": Buffer.from([0, 1, 2, 3, 0, 0, 7]) });
    const raw = await workspaceReduce(root, "blob.dat", [], {});
    expect(raw).toMatch(/binary/i);
  });
});

describe("workspace read miss — granted folders", () => {
  async function projectLayout() {
    const project = await makeTempDir("mokun-grants-");
    const chat = path.join(project, "chats", "6f1c2a9e-0d4b-4c1a-9a53-2b7e8d1f4c10");
    const system = path.join(project, "brand-kit");
    const outside = await makeTempDir("mokun-outside-");
    await mkdir(chat, { recursive: true });
    await mkdir(system, { recursive: true });
    await writeFile(path.join(system, "colors.css"), ":root { --ink: #123; }\n");
    await writeFile(path.join(project, "BRIEF.md"), "# Brief\n");
    await writeFile(path.join(outside, "colors.css"), "x\n");
    await symlink(outside, path.join(system, "elsewhere"));
    const reader = new WorkspaceRead(chat, {
      extraRoots: [system, path.join(project, "BRIEF.md")]
    });
    return { project, chat, system, outside, reader };
  }

  it("suggests the absolute path under a folder grant named like the first segment", async () => {
    const { system, reader } = await projectLayout();
    const result = await reader.execute("brand-kit/colors.css");
    expect(result).toMatchObject({ success: false });
    if (result.success) return;
    expect(result.suggestions?.[0]).toBe(path.join(system, "colors.css"));
    expect(result.error).toContain("absolute path");
  });

  it("suggests the grant folder itself for a listing of its name", async () => {
    const { system, reader } = await projectLayout();
    const result = await reader.execute("brand-kit");
    if (result.success) throw new Error("expected a miss");
    expect(result.suggestions?.[0]).toBe(system);
  });

  it("suggests a file grant by its name", async () => {
    const { project, reader } = await projectLayout();
    const result = await reader.execute("BRIEF.md");
    if (result.success) throw new Error("expected a miss");
    expect(result.suggestions?.[0]).toBe(path.join(project, "BRIEF.md"));
  });

  it("finds a path directly below a folder grant whatever its name", async () => {
    const { system, reader } = await projectLayout();
    const result = await reader.execute("colors.css");
    if (result.success) throw new Error("expected a miss");
    expect(result.suggestions?.[0]).toBe(path.join(system, "colors.css"));
  });

  it("suggests no grant path for a path that exists nowhere", async () => {
    const { project, reader } = await projectLayout();
    const result = await reader.execute("brand-kit/missing.css");
    if (result.success) throw new Error("expected a miss");
    expect((result.suggestions ?? []).filter((s) => s.startsWith(project))).toEqual([]);
    expect(result.error).not.toContain("absolute path");
  });

  it("never suggests a path the sandbox rejects, and never remaps the read", async () => {
    const { system, outside, reader } = await projectLayout();
    const escaped = await reader.execute("elsewhere/colors.css");
    if (escaped.success) throw new Error("expected a miss");
    expect(escaped.suggestions ?? []).not.toContain(path.join(system, "elsewhere", "colors.css"));
    expect((escaped.suggestions ?? []).some((s) => s.startsWith(outside))).toBe(false);
    const upward = await reader.execute("../nowhere/brand-kit/colors.css");
    if (upward.success) throw new Error("expected a miss");
    expect(upward.suggestions ?? []).not.toContain(path.join(system, "colors.css"));
  });
});

describe("workspace read miss — workspace suggestions", () => {
  it("names only files that exist, never an invented src/ location", async () => {
    const root = await folderWith({ "notes.md": "x\n" });
    await mkdir(path.join(root, "docs"), { recursive: true });
    await writeFile(path.join(root, "docs", "uploads-guide.md"), "x\n");
    const miss = await new WorkspaceRead(root).execute("uploads");
    if (miss.success) throw new Error("expected a miss");
    expect(miss.error).toBe("File does not exist: uploads");
    expect(miss.error).not.toContain("src/");
    expect(miss.suggestions).toEqual([path.join("docs", "uploads-guide.md")]);
  });

  it("leaves a miss without a similar file with no suggestion", async () => {
    const root = await folderWith({ "notes.md": "x\n" });
    const miss = await new WorkspaceRead(root).execute("package.json");
    if (miss.success) throw new Error("expected a miss");
    expect(miss.error).toBe("File does not exist: package.json");
    expect(miss.suggestions).toEqual([]);
  });
});
