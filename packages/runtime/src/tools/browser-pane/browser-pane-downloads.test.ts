import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { makeTempDir } from "@mokun/core/test-support";
import type { Download, Page } from "playwright";
import { describe, expect, it, vi } from "vitest";

import {
  BROWSER_PANE_MAX_DOWNLOADS,
  BrowserPaneDownloads,
  browserPaneDownloadFolder,
  safeDownloadName
} from "./browser-pane-downloads.js";

type Handler = (arg: unknown) => void;

/** A page that only records its listeners, and a download made of `body`. */
function fakePage(): { page: Page; emit: (event: string, arg?: unknown) => void } {
  const handlers = new Map<string, Handler[]>();
  const main = {};
  const page = {
    on: (event: string, handler: Handler) => {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
    },
    mainFrame: () => main
  } as unknown as Page;
  return {
    page,
    emit: (event, arg) => {
      for (const handler of handlers.get(event) ?? []) handler(arg);
    }
  };
}

function fakeDownload(name: string, body: Buffer, failure: string | null = null): Download {
  return {
    suggestedFilename: () => name,
    createReadStream: async () => Readable.from([body]),
    failure: async () => failure
  } as unknown as Download;
}

async function settled(downloads: BrowserPaneDownloads): Promise<void> {
  const note = await downloads.mark().finish(0);
  void note;
  await vi.waitFor(() =>
    expect(downloads.list().every((entry) => entry.state !== "running")).toBe(true)
  );
}

describe("safeDownloadName", () => {
  it("keeps one plain file name and nothing a path or a shell could use", () => {
    expect(safeDownloadName("report.pdf")).toBe("report.pdf");
    expect(safeDownloadName("../../etc/passwd")).toBe("passwd");
    expect(safeDownloadName("..\\..\\windows\\evil.exe")).toBe("evil.exe");
    expect(safeDownloadName(".bashrc")).toBe("bashrc");
    expect(safeDownloadName("a<b>:c|d?.txt")).toBe("a_b__c_d_.txt");
    expect(safeDownloadName("line\nbreak\u0000.txt")).toBe("line_break_.txt");
    expect(safeDownloadName("...")).toBe("download");
    expect(safeDownloadName("")).toBe("download");
  });

  it("cuts a long name by bytes and keeps its extension", () => {
    const name = safeDownloadName(`${"文".repeat(200)}.csv`);
    expect(name.endsWith(".csv")).toBe(true);
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(204);
  });
});

describe("BrowserPaneDownloads", () => {
  it("streams a download into the folder under a safe name and never replaces a file", async () => {
    const root = await makeTempDir("mokun-downloads-");
    const dir = path.join(root, "uploads");
    await mkdir(dir);
    await writeFile(path.join(dir, "data.csv"), "mine");
    const downloads = new BrowserPaneDownloads({
      folder: () => ({ dir, base: root }),
      onChange: vi.fn()
    });
    const { page, emit } = fakePage();
    downloads.watch(page);
    emit("download", fakeDownload("../data.csv", Buffer.from("a,b\n1,2")));
    await settled(downloads);
    const [entry] = downloads.list();
    expect(entry).toMatchObject({ name: "data (2).csv", state: "done", bytes: 7 });
    expect(entry?.path).toBe(path.join(dir, "data (2).csv"));
    expect(await readFile(path.join(dir, "data.csv"), "utf8")).toBe("mine");
    expect(await readFile(path.join(dir, "data (2).csv"), "utf8")).toBe("a,b\n1,2");
    expect((await readdir(dir)).sort()).toEqual(["data (2).csv", "data.csv"]);
    expect(downloads.listForAgent()[0]).toMatchObject({
      path: path.join("uploads", "data (2).csv")
    });
  });

  it("fails past the size limit and leaves no file behind", async () => {
    const root = await makeTempDir("mokun-downloads-");
    const dir = path.join(root, "uploads");
    const downloads = new BrowserPaneDownloads({
      folder: () => ({ dir, base: root }),
      onChange: vi.fn(),
      maxBytes: 8
    });
    const { page, emit } = fakePage();
    downloads.watch(page);
    emit("download", fakeDownload("big.bin", Buffer.alloc(32)));
    await settled(downloads);
    expect(downloads.list()[0]).toMatchObject({ state: "failed" });
    expect(downloads.list()[0]?.error).toMatch(/download limit/);
    expect(await readdir(dir)).toEqual([]);
  });

  it("reports a transfer the browser itself failed, and a chat without a folder", async () => {
    const root = await makeTempDir("mokun-downloads-");
    const dir = path.join(root, "uploads");
    let folder: { dir: string; base: string } | undefined = { dir, base: root };
    const downloads = new BrowserPaneDownloads({ folder: () => folder, onChange: vi.fn() });
    const { page, emit } = fakePage();
    downloads.watch(page);
    emit("download", fakeDownload("cut.zip", Buffer.from("x"), "net::ERR_CONNECTION_RESET"));
    await settled(downloads);
    expect(downloads.list()[0]).toMatchObject({
      state: "failed",
      error: "net::ERR_CONNECTION_RESET"
    });
    expect(await readdir(dir)).toEqual([]);
    folder = undefined;
    emit("download", fakeDownload("later.zip", Buffer.from("x")));
    await settled(downloads);
    expect(downloads.list()[1]?.error).toMatch(/no folder/);
  });

  it("keeps a bounded list and waits for a navigation that may still become a download", async () => {
    const root = await makeTempDir("mokun-downloads-");
    const downloads = new BrowserPaneDownloads({
      folder: () => ({ dir: path.join(root, "d"), base: root }),
      onChange: vi.fn()
    });
    const { page, emit } = fakePage();
    downloads.watch(page);
    for (let index = 0; index < BROWSER_PANE_MAX_DOWNLOADS + 5; index += 1) {
      emit("download", fakeDownload(`f${index}.txt`, Buffer.from("x")));
      await settled(downloads);
    }
    expect(downloads.list()).toHaveLength(BROWSER_PANE_MAX_DOWNLOADS);
    expect(downloads.list()[0]?.name).toBe("f5.txt");

    const mark = downloads.mark();
    const request = { isNavigationRequest: () => true, frame: () => page.mainFrame() };
    emit("request", request);
    const pending = mark.finish(2_000);
    emit("download", fakeDownload("late.txt", Buffer.from("late")));
    const notes = await pending;
    expect(notes).toEqual([{ name: "late.txt", path: path.join("d", "late.txt"), state: "done" }]);
  });

  it("uploads/ for a chat, .mokun/downloads for a repository", () => {
    expect(browserPaneDownloadFolder("/chats/a", true)).toEqual({
      dir: path.join("/chats/a", "uploads"),
      base: "/chats/a"
    });
  });
});
