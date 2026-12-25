import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  createWorkspaceWatcher,
  defaultBackendKind,
  type FsChangeEvent,
  type FsWatchFn,
  type WatchBackendKind,
  type WorkspaceWatcherOptions
} from "./fs-watcher.js";
import { directoryWatchBudget } from "./fs-watcher-walk.js";
import { loadGitIgnoredDirectories } from "../workspace/watch-noise-path.js";

vi.mock("../utils/unknown-error.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils/unknown-error.js")>()),
  noteSuppressedError: vi.fn()
}));

const stops: Array<() => void> = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.mocked(noteSuppressedError).mockClear();
});

const NO_IGNORED = async () => new Set<string>();
const DEADLINE_MS = 15_000;

async function waitFor(predicate: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + DEADLINE_MS;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

function tempRoot(): string {
  return realpathSync(makeTempDirSync("mokun-fs-watcher-"));
}

function watchCollecting(root: string, options: WorkspaceWatcherOptions = {}) {
  const events: FsChangeEvent[] = [];
  const { watcher, stop } = createWorkspaceWatcher(root, (event) => events.push(event), {
    loadIgnoredDirectories: NO_IGNORED,
    ...options
  });
  stops.push(stop);
  const seen = (event: FsChangeEvent["event"], rel: string) =>
    events.some((e) => e.event === event && e.path.split(path.sep).join("/") === rel);
  return { events, watcher, stop, seen };
}

/**
 * FSEvents starts delivering a moment after `fs.watch` returned: write probe
 * files until one is reported, so the test's own writes cannot fall in that gap.
 */
async function armed(root: string, collector: ReturnType<typeof watchCollecting>): Promise<void> {
  await collector.watcher.ready;
  for (let probe = 0; !collector.events.some((e) => e.path.startsWith(".arm")); probe += 1) {
    writeFileSync(path.join(root, `.arm${probe}`), "x");
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (probe > 100) throw new Error("watcher never delivered an event");
  }
  collector.events.length = 0;
}

/** `armed` for a watched file, which only ever reports itself: repeats `write` until it is reported. */
async function armedByFile(
  collector: ReturnType<typeof watchCollecting>,
  write: () => void
): Promise<void> {
  await collector.watcher.ready;
  for (let probe = 0; collector.events.length === 0; probe += 1) {
    write();
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (probe > 100) throw new Error("watcher never delivered an event");
  }
}

/** Writes `sentinel` and waits for its `add`: everything written before it has been reported. */
async function flush(root: string, collector: ReturnType<typeof watchCollecting>): Promise<void> {
  writeFileSync(path.join(root, "sentinel.txt"), "x");
  await waitFor(() => collector.seen("add", "sentinel.txt"), "the sentinel file");
}

describe.each<WatchBackendKind>(["native", "walk"])(
  "createWorkspaceWatcher (%s backend)",
  (backend) => {
    it("maps file system changes to add / change / unlink / addDir", async () => {
      const root = tempRoot();
      const w = watchCollecting(root, { backend });
      await armed(root, w);

      mkdirSync(path.join(root, "sub"));
      await waitFor(() => w.seen("addDir", "sub"), "addDir");
      writeFileSync(path.join(root, "sub", "a.txt"), "one");
      await waitFor(() => w.seen("add", "sub/a.txt"), "add in a new directory");

      w.events.length = 0;
      appendFileSync(path.join(root, "sub", "a.txt"), "two");
      await waitFor(
        () => w.seen("change", "sub/a.txt") || w.seen("add", "sub/a.txt"),
        "a write to an existing file"
      );

      rmSync(path.join(root, "sub", "a.txt"));
      await waitFor(() => w.seen("unlink", "sub/a.txt"), "unlink");
    });

    it("does not report noise directories below the root", async () => {
      const root = tempRoot();
      mkdirSync(path.join(root, "node_modules"));
      const w = watchCollecting(root, { backend });
      await armed(root, w);

      writeFileSync(path.join(root, "node_modules", "x.js"), "x");
      mkdirSync(path.join(root, "dist"));
      writeFileSync(path.join(root, "dist", "y.js"), "y");
      await flush(root, w);

      expect(w.events.filter((e) => /node_modules|dist/.test(e.path))).toEqual([]);
    });

    it("filters gitignored directories but keeps gitignored files", async () => {
      const root = tempRoot();
      execFileSync("git", ["init", "-q"], { cwd: root });
      writeFileSync(path.join(root, ".gitignore"), "out/\n.env\n");
      mkdirSync(path.join(root, "out"));
      const w = watchCollecting(root, {
        backend,
        loadIgnoredDirectories: loadGitIgnoredDirectories
      });
      await armed(root, w);

      writeFileSync(path.join(root, "out", "bundle.js"), "x");
      writeFileSync(path.join(root, ".env"), "KEY=1");
      await waitFor(() => w.seen("add", ".env"), "the ignored file");
      await flush(root, w);

      expect(w.events.filter((e) => e.path.startsWith("out"))).toEqual([]);
    });

    it("still reports a root that lives inside a noise-named folder", async () => {
      const root = path.join(tempRoot(), ".mokun", "skills");
      mkdirSync(root, { recursive: true });
      const w = watchCollecting(root, { backend });
      await armed(root, w);

      mkdirSync(path.join(root, "deck"));
      writeFileSync(path.join(root, "deck", "SKILL.md"), "x");
      await waitFor(() => w.seen("add", "deck/SKILL.md"), "a file below the root");
    });

    it("stops reporting after stop()", async () => {
      const root = tempRoot();
      const stopped = watchCollecting(root, { backend });
      const observer = watchCollecting(root, { backend });
      await armed(root, stopped);
      await armed(root, observer);
      stopped.stop();
      stopped.events.length = 0;
      expect(stopped.watcher.watching).toBe(false);

      await flush(root, observer);
      expect(stopped.events).toEqual([]);
    });
  }
);

describe("createWorkspaceWatcher single-file roots", () => {
  it("reports a file that exists and ignores its siblings", async () => {
    const root = tempRoot();
    const file = path.join(root, "installed_plugins.json");
    writeFileSync(file, "{}");
    const w = watchCollecting(file);
    await armedByFile(w, () => appendFileSync(file, " "));
    w.events.length = 0;

    writeFileSync(path.join(root, "other.json"), "{}");
    appendFileSync(file, " ");
    await waitFor(() => w.events.length > 0, "a change of the file");
    expect(w.events.every((e) => e.path === "installed_plugins.json")).toBe(true);
  });

  it("picks up a file that appears later", async () => {
    const root = tempRoot();
    const file = path.join(root, "settings.json");
    const w = watchCollecting(file);

    await armedByFile(w, () => {
      rmSync(file, { force: true });
      writeFileSync(file, "{}");
    });
    await waitFor(() => w.seen("add", "settings.json"), "the file to appear");
  });
});

interface FakeEntry {
  target: string;
  options: { recursive?: boolean };
  listener: (eventType: string, filename: string | null) => void;
  closes: number;
  errorListeners: Array<(error: Error) => void>;
}

function fakeWatch() {
  const entries: FakeEntry[] = [];
  const watch: FsWatchFn = (target, options, listener) => {
    const entry: FakeEntry = { target, options, listener, closes: 0, errorListeners: [] };
    entries.push(entry);
    return {
      close: () => {
        entry.closes += 1;
      },
      on: (_event, errorListener) => entry.errorListeners.push(errorListener)
    };
  };
  return { entries, watch };
}

function failure(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: watch failed`), { code });
}

describe("createWorkspaceWatcher degrade path", () => {
  it("degrades once when the watch cannot be opened", () => {
    const root = tempRoot();
    const error = failure("EMFILE");
    const onDegraded = vi.fn();
    const { watcher } = createWorkspaceWatcher(root, undefined, {
      backend: "native",
      loadIgnoredDirectories: NO_IGNORED,
      watch: () => {
        throw error;
      },
      onDegraded
    });

    expect(watcher.watching).toBe(false);
    expect(onDegraded).toHaveBeenCalledTimes(1);
    expect(onDegraded).toHaveBeenCalledWith(error);
    expect(noteSuppressedError).toHaveBeenCalledWith("fs-watcher", error, "best-effort");
  });

  it("closes every handle on the first async error and ignores everything after", async () => {
    const root = tempRoot();
    mkdirSync(path.join(root, "a", "b"), { recursive: true });
    mkdirSync(path.join(root, "c"));
    const fake = fakeWatch();
    const onEvent = vi.fn();
    const onDegraded = vi.fn();
    const { watcher } = createWorkspaceWatcher(root, onEvent, {
      backend: "walk",
      maxDirectoryWatches: 100,
      loadIgnoredDirectories: NO_IGNORED,
      watch: fake.watch,
      onDegraded
    });
    await waitFor(() => fake.entries.length === 4, "one watch per directory");
    expect(fake.entries.every((e) => e.options.recursive !== true)).toBe(true);

    const error = failure("ENOSPC");
    fake.entries[1]!.errorListeners[0]!(error);
    fake.entries[2]!.errorListeners[0]!(failure("EACCES"));
    fake.entries[0]!.listener("rename", "late.txt");

    expect(watcher.watching).toBe(false);
    expect(fake.entries.map((e) => e.closes)).toEqual([1, 1, 1, 1]);
    expect(onDegraded).toHaveBeenCalledTimes(1);
    expect(noteSuppressedError).toHaveBeenCalledTimes(1);
    expect(onEvent).not.toHaveBeenCalled();
    expect(fake.entries).toHaveLength(4);
  });

  it("degrades instead of watching a tree beyond the budget", async () => {
    const root = tempRoot();
    for (const dir of ["a", "b", "c", "d"]) mkdirSync(path.join(root, dir));
    const fake = fakeWatch();
    const onDegraded = vi.fn();
    const { watcher } = createWorkspaceWatcher(root, undefined, {
      backend: "walk",
      maxDirectoryWatches: 3,
      loadIgnoredDirectories: NO_IGNORED,
      watch: fake.watch,
      onDegraded
    });
    await waitFor(() => onDegraded.mock.calls.length > 0, "the budget overrun");

    expect(watcher.watching).toBe(false);
    expect(onDegraded.mock.calls[0]![0]).toMatchObject({ code: "EWATCHBUDGET" });
    expect(fake.entries).toHaveLength(3);
    expect(fake.entries.map((e) => e.closes)).toEqual([1, 1, 1]);
  });

  it("skips a directory that vanished before it could be watched", async () => {
    const root = tempRoot();
    mkdirSync(path.join(root, "gone"));
    const fake = fakeWatch();
    const onDegraded = vi.fn();
    createWorkspaceWatcher(root, undefined, {
      backend: "walk",
      maxDirectoryWatches: 10,
      loadIgnoredDirectories: NO_IGNORED,
      watch: (target, options, listener) => {
        if (target.endsWith("gone")) throw failure("ENOENT");
        return fake.watch(target, options, listener);
      },
      onDegraded
    });
    await waitFor(() => fake.entries.length === 1, "the root watch");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onDegraded).not.toHaveBeenCalled();
  });
});

describe("createWorkspaceWatcher event handling", () => {
  it("reports a path once per fs callback tick", () => {
    const root = tempRoot();
    writeFileSync(path.join(root, "a.txt"), "x");
    const fake = fakeWatch();
    const onEvent = vi.fn();
    createWorkspaceWatcher(root, onEvent, {
      backend: "native",
      loadIgnoredDirectories: NO_IGNORED,
      watch: fake.watch
    });

    fake.entries[0]!.listener("change", "a.txt");
    fake.entries[0]!.listener("change", "a.txt");
    expect(onEvent.mock.calls).toEqual([[{ event: "change", path: "a.txt" }]]);
  });

  it("reloads the ignored directories when a .gitignore changes", async () => {
    const root = tempRoot();
    const fake = fakeWatch();
    const load = vi.fn(async () => new Set<string>());
    const { watcher } = createWorkspaceWatcher(root, undefined, {
      backend: "native",
      loadIgnoredDirectories: load,
      watch: fake.watch
    });
    await watcher.ready;
    expect(load).toHaveBeenCalledTimes(1);

    fake.entries[0]!.listener("change", path.join("pkg", ".gitignore"));
    await waitFor(() => load.mock.calls.length === 2, "the reload");
  });

  it("judges events by name until the ignored directories are loaded", async () => {
    const root = tempRoot();
    mkdirSync(path.join(root, "out"));
    writeFileSync(path.join(root, "out", "a.js"), "x");
    writeFileSync(path.join(root, "keep.js"), "x");
    const fake = fakeWatch();
    const onEvent = vi.fn();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { watcher } = createWorkspaceWatcher(root, onEvent, {
      backend: "native",
      loadIgnoredDirectories: async () => {
        await gate;
        return new Set(["out"]);
      },
      watch: fake.watch
    });

    fake.entries[0]!.listener("rename", path.join("out", "a.js"));
    expect(onEvent).toHaveBeenCalledTimes(1);

    release();
    await watcher.ready;
    onEvent.mockClear();
    await new Promise((resolve) => setImmediate(resolve));
    fake.entries[0]!.listener("rename", path.join("out", "a.js"));
    fake.entries[0]!.listener("rename", "keep.js");
    expect(onEvent.mock.calls).toEqual([[{ event: "add", path: "keep.js" }]]);
  });
});

describe("watch backend selection", () => {
  it("uses the native recursive watch on macOS and Windows only", () => {
    expect(defaultBackendKind("darwin")).toBe("native");
    expect(defaultBackendKind("win32")).toBe("native");
    expect(defaultBackendKind("linux")).toBe("walk");
  });

  it("takes a share of the kernel inotify limit as the directory budget", () => {
    const root = tempRoot();
    const limitFile = path.join(root, "max_user_watches");
    writeFileSync(limitFile, "65536\n");
    expect(directoryWatchBudget(limitFile)).toBe(32_768);
    expect(directoryWatchBudget(path.join(root, "missing"))).toBeGreaterThan(0);
  });
});
