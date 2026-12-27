import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import {
  FILE_STABLE_MS,
  type AgentCatalogEntry,
  type AgentTriggerDiagnosticWire
} from "@mokun/runtime";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import { fileSignature, folderPathProblem } from "@mokun/runtime";
import { AgentRunLedger } from "@mokun/runtime";
import { AgentFolderTriggers, folderTriggerKey, type FolderFeed } from "@mokun/runtime";
import type { AgentRunStart } from "@mokun/runtime";
import type { ScheduledAgent } from "@mokun/runtime";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-02T09:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

class FakeFeed implements FolderFeed {
  watching = true;
  private events: Array<(e: { event: string; path: string }) => void> = [];
  private settledListeners: Array<
    (b: { revision: number; paths: string[]; overflow: boolean }) => void
  > = [];
  private revision = 0;
  onEvent(l: (e: { event: string; path: string }) => void) {
    this.events.push(l);
    return () => undefined;
  }
  onSettled(l: (b: { revision: number; paths: string[]; overflow: boolean }) => void) {
    this.settledListeners.push(l);
    return () => undefined;
  }
  /** Files appear (or change), then the burst settles. */
  burst(paths: string[], overflow = false, event = "add") {
    for (const p of paths) for (const l of this.events) l({ event, path: p });
    this.revision += 1;
    for (const l of this.settledListeners) l({ revision: this.revision, paths, overflow });
  }
}

/** Time passes: a settle window and a little more, with every timer and promise it releases. */
const settle = () => vi.advanceTimersByTimeAsync(FILE_STABLE_MS + 50);

interface Setup {
  inbox: string;
  root: string;
}

async function prepare(
  trigger: Record<string, unknown>
): Promise<Setup & { agent: ScheduledAgent }> {
  const root = await makeTempDir("mokun-folder-trigger-");
  vi.stubEnv("HOME", root);
  const inbox = path.join(root, "Inbox");
  mkdirSync(path.join(inbox, "2026"), { recursive: true });
  const entry = {
    name: "intake",
    prompt: "File the documents",
    source: "project",
    triggers: [{ kind: "folder", path: inbox, ...trigger }]
  } as unknown as AgentCatalogEntry;
  return { root, inbox, agent: { project: { projectId: "alpha", root }, entry } };
}

/** One runtime's folder triggers over the ledger of `root`; a second call is a restart or a peer. */
function runtime(
  agent: ScheduledAgent,
  root: string,
  startRun?: Mock<(request: unknown) => Promise<AgentRunStart>>
) {
  const feed = new FakeFeed();
  const run =
    startRun ??
    vi.fn(async (_request: unknown): Promise<AgentRunStart> => ({
      status: "started",
      sessionId: "s1"
    }));
  let diagnostics: AgentTriggerDiagnosticWire[] = [];
  let active = true;
  let paused = false;
  const ledger = new AgentRunLedger(root);
  const triggers = new AgentFolderTriggers({
    agents: () => [agent],
    home: (a) => a.project,
    startRun: run,
    paused: () => paused,
    ledger,
    active: () => active,
    onDiagnostics: (list) => (diagnostics = list),
    feedFor: () => feed
  });
  return {
    ledger,
    feed,
    startRun: run,
    triggers,
    diagnostics: () => diagnostics,
    setActive: (v: boolean) => (active = v),
    setPaused: (v: boolean) => (paused = v)
  };
}

async function setup(trigger: Record<string, unknown>) {
  const { root, inbox, agent } = await prepare(trigger);
  const rt = runtime(agent, root);
  rt.triggers.sync();
  const touch = (rel: string, content = "x") => writeFileSync(path.join(inbox, rel), content);
  return { inbox, root, agent, touch, ...rt };
}

const keyOf = (t: { root: string; inbox: string }, pattern = "") =>
  folderTriggerKey(t.root, "intake", { kind: "folder", path: t.inbox, pattern } as never);

describe("AgentFolderTriggers", () => {
  it("starts one run per settled batch with the new files and the folder as read grant", async () => {
    const t = await setup({ pattern: "*.pdf" });
    t.touch("a.pdf");
    t.touch("b.pdf");
    t.touch("notes.txt");
    t.feed.burst(["b.pdf", "a.pdf", "notes.txt"]);
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(1);
    expect(t.startRun).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "folder",
        files: [path.join(t.inbox, "a.pdf"), path.join(t.inbox, "b.pdf")],
        readFolders: [t.inbox]
      })
    );
  });

  it("hands a file over only once its size and mtime held still for a settle window", async () => {
    const t = await setup({});
    t.touch("big.bin", "first part");
    t.feed.burst(["big.bin"]);
    await vi.advanceTimersByTimeAsync(FILE_STABLE_MS / 2);
    // The copy is still going: the writer appends, the watcher reports a change.
    appendFileSync(path.join(t.inbox, "big.bin"), " and more");
    t.feed.burst(["big.bin"], false, "change");
    await vi.advanceTimersByTimeAsync(FILE_STABLE_MS / 2 + 10);
    expect(t.startRun).not.toHaveBeenCalled();

    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(1);
    // What the run was handed is the complete file, and it counts as taken with that size.
    const taken = fileSignature(path.join(t.inbox, "big.bin"))!;
    expect(taken.size).toBe("first part and more".length);
    expect(t.ledger.isSeen(keyOf(t), path.join(t.inbox, "big.bin"), taken)).toBe(true);
  });

  it("ignores a change event of a file that is not waiting", async () => {
    const t = await setup({});
    t.touch("a.txt");
    t.feed.burst(["a.txt"]);
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(1);
    appendFileSync(path.join(t.inbox, "a.txt"), " edited");
    t.feed.burst(["a.txt"], false, "change");
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(1);
  });

  it("drops the files that arrive while the agent is paused and never brings them back", async () => {
    const t = await setup({ pattern: "*.pdf" });
    t.setPaused(true);
    t.touch("a.pdf");
    t.feed.burst(["a.pdf"]);
    await settle();
    expect(t.startRun).not.toHaveBeenCalled();

    t.setPaused(false);
    t.triggers.serve();
    await settle();
    expect(t.startRun).not.toHaveBeenCalled();

    // Not even a restart that rescans the folder finds it again.
    const restarted = runtime(t.agent, t.root);
    restarted.triggers.sync();
    await settle();
    expect(restarted.startRun).not.toHaveBeenCalled();

    t.touch("b.pdf");
    t.feed.burst(["b.pdf"]);
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(1);
    expect(t.startRun).toHaveBeenCalledWith(
      expect.objectContaining({ files: [path.join(t.inbox, "b.pdf")] })
    );
  });

  it("does not start again for a replace-save of a file a run already took", async () => {
    const t = await setup({ pattern: "*.pdf" });
    t.touch("a.pdf");
    t.feed.burst(["a.pdf"]);
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(1);

    // The editor saves over it: an add event again, same size and mtime.
    t.feed.burst(["a.pdf"]);
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(1);

    // Changed content is new.
    writeFileSync(path.join(t.inbox, "a.pdf"), "a longer revision");
    t.feed.burst(["a.pdf"]);
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(2);
  });

  it("remembers taken files across a restart of the trigger", async () => {
    const t = await setup({ pattern: "*.pdf" });
    t.touch("a.pdf");
    t.feed.burst(["a.pdf"]);
    await settle();
    const reread = new AgentRunLedger(t.root);
    const file = path.join(t.inbox, "a.pdf");
    expect(reread.isSeen(keyOf(t, "*.pdf"), file, fileSignature(file)!)).toBe(true);
  });

  it("takes no file that was already there when the trigger is first seen", async () => {
    const { root, inbox, agent } = await prepare({ pattern: "*.pdf" });
    writeFileSync(path.join(inbox, "old.pdf"), "x");
    const first = runtime(agent, root);
    first.triggers.sync();
    await settle();
    expect(first.startRun).not.toHaveBeenCalled();
    // A later start of the same trigger does not find it either: it was recorded as seen.
    const again = runtime(agent, root);
    again.triggers.sync();
    await settle();
    expect(again.startRun).not.toHaveBeenCalled();
  });

  it("takes the files that arrived while no runtime was watching, once", async () => {
    const { root, inbox, agent } = await prepare({ pattern: "*.pdf" });
    const first = runtime(agent, root);
    first.triggers.sync();
    first.triggers.stop();

    writeFileSync(path.join(inbox, "while-away.pdf"), "x");
    writeFileSync(path.join(inbox, "notes.txt"), "x");
    const second = runtime(agent, root);
    second.triggers.sync();
    await settle();
    expect(second.startRun).toHaveBeenCalledTimes(1);
    expect(second.startRun).toHaveBeenCalledWith(
      expect.objectContaining({ files: [path.join(inbox, "while-away.pdf")] })
    );

    const third = runtime(agent, root);
    third.triggers.sync();
    await settle();
    expect(third.startRun).not.toHaveBeenCalled();
  });

  it("rescans the folder after an overflow batch and takes only unseen, matching files", async () => {
    const t = await setup({ pattern: "*.pdf" });
    t.touch("old.pdf");
    t.feed.burst(["old.pdf"]);
    await settle();
    t.startRun.mockClear();

    t.touch("one.pdf");
    t.touch("two.pdf");
    t.touch("skip.txt");
    t.touch("2026/deep.pdf");
    // The watcher lost the itemised paths: only the overflow flag arrives.
    t.feed.burst([], true);
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(1);
    expect(t.startRun).toHaveBeenCalledWith(
      expect.objectContaining({
        files: [path.join(t.inbox, "one.pdf"), path.join(t.inbox, "two.pdf")]
      })
    );
  });

  it("looks into subfolders only when the trigger is recursive", async () => {
    const flat = await setup({ pattern: "*.pdf", recursive: false });
    flat.touch("2026/deep.pdf");
    flat.feed.burst(["2026/deep.pdf"]);
    await settle();
    expect(flat.startRun).not.toHaveBeenCalled();

    const deep = await setup({ pattern: "*.pdf", recursive: true });
    deep.touch("2026/deep.pdf");
    deep.feed.burst(["2026/deep.pdf"]);
    await settle();
    expect(deep.startRun).toHaveBeenCalledWith(
      expect.objectContaining({ files: [path.join(deep.inbox, "2026", "deep.pdf")] })
    );
  });

  it("ignores files that are gone again by the time the burst settles", async () => {
    const t = await setup({});
    t.feed.burst(["ghost.pdf"]);
    await settle();
    expect(t.startRun).not.toHaveBeenCalled();
    expect(t.ledger.dueOccurrences()).toEqual([]);
  });

  it("keeps files for a busy agent, even across a restart, and hands them over when it frees", async () => {
    const t = await setup({});
    t.startRun.mockResolvedValue({ status: "deferred", reason: "agent_busy", blockedBy: "s0" });
    t.touch("a.pdf");
    t.feed.burst(["a.pdf"]);
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(1);
    expect(t.ledger.dueOccurrences()).toMatchObject([
      { kind: "folder", attempts: 1, lastReason: "agent_busy" }
    ]);

    // More files arrive while the agent is still busy: they join the same batch.
    t.touch("b.pdf");
    t.feed.burst(["b.pdf"]);
    await settle();

    // The runtime restarts; the files wait in the ledger.
    t.triggers.stop();
    const busy = vi.fn(async (_request: unknown): Promise<AgentRunStart> => ({
      status: "deferred",
      reason: "agent_busy",
      blockedBy: "s0"
    }));
    const restarted = runtime(t.agent, t.root, busy);
    restarted.triggers.sync();
    await settle();
    expect(restarted.startRun).toHaveBeenLastCalledWith(
      expect.objectContaining({ files: [path.join(t.inbox, "a.pdf"), path.join(t.inbox, "b.pdf")] })
    );
    expect(restarted.ledger.dueOccurrences()).toHaveLength(2);

    // The busy run ends: the next attempt starts them.
    busy.mockResolvedValue({ status: "started", sessionId: "s2" });
    restarted.triggers.serve({ force: true });
    await settle();
    expect(restarted.ledger.dueOccurrences()).toEqual([]);
  });

  it("leaves the folder alone while another runtime owns the triggers", async () => {
    const t = await setup({});
    t.setActive(false);
    t.touch("a.pdf");
    t.feed.burst(["a.pdf"]);
    await settle();
    expect(t.startRun).not.toHaveBeenCalled();
  });

  it("notes files while another runtime owns the triggers and hands them over on takeover", async () => {
    const t = await setup({ pattern: "*.pdf" });
    t.setActive(false);
    t.touch("a.pdf");
    t.feed.burst(["a.pdf"]);
    await settle();
    expect(t.startRun).not.toHaveBeenCalled();
    t.setActive(true);
    t.triggers.serve();
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(1);
  });

  it("reports a missing folder instead of failing, and recovers when it appears", async () => {
    const root = await makeTempDir("mokun-folder-missing-");
    vi.stubEnv("HOME", root);
    const missing = path.join(root, "Later");
    const entry = {
      name: "intake",
      prompt: "p",
      source: "project",
      triggers: [{ kind: "folder", path: missing }]
    } as unknown as AgentCatalogEntry;
    const rt = runtime({ project: { projectId: "alpha", root }, entry }, root);
    rt.triggers.sync();
    expect(rt.diagnostics()).toHaveLength(1);
    expect(rt.diagnostics()[0]!.message).toContain("does not exist");
    expect(rt.diagnostics()[0]).toMatchObject({ code: "folder_missing", subject: missing });
    mkdirSync(missing);
    rt.triggers.sync();
    expect(rt.diagnostics()).toEqual([]);
  });

  it("reports one diagnostic when the watcher stops", async () => {
    const t = await setup({});
    t.feed.watching = false;
    t.feed.burst([], true);
    t.feed.burst([], true);
    expect(t.diagnostics()).toHaveLength(1);
    expect(t.diagnostics()[0]!.message).toContain("stopped");
  });

  it("keeps the file when a start throws and retries it later", async () => {
    const t = await setup({ pattern: "*.pdf" });
    t.startRun.mockRejectedValueOnce(new Error("boom"));
    t.touch("a.pdf");
    t.feed.burst(["a.pdf"]);
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(1);
    t.triggers.serve({ force: true });
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(2);
    expect(t.startRun).toHaveBeenLastCalledWith(
      expect.objectContaining({ files: [path.join(t.inbox, "a.pdf")] })
    );
  });

  it("retries a blocked file with a growing gap, and at once when forced", async () => {
    const t = await setup({ pattern: "*.pdf" });
    t.startRun.mockResolvedValue({
      status: "blocked",
      reason: "model_unreachable:x",
      problems: [{ code: "model_unreachable", subject: "x" }]
    });
    t.touch("a.pdf");
    t.feed.burst(["a.pdf"]);
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(1);
    // The tick comes too early: still waiting.
    await vi.advanceTimersByTimeAsync(10_000);
    t.triggers.serve();
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    t.triggers.serve();
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(2);
    // The second failure doubles the wait.
    await vi.advanceTimersByTimeAsync(31_000);
    t.triggers.serve();
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(2);
    t.triggers.serve({ force: true });
    await settle();
    expect(t.startRun).toHaveBeenCalledTimes(3);
  });

  it("refuses a trigger on the root, the home folder or a relative path", async () => {
    for (const bad of ["/", "relative/dir", "~"]) {
      const t = await setup({ path: bad });
      expect(t.diagnostics()[0]?.message).toContain("cannot be watched");
      t.feed.burst(["a.pdf"]);
      await settle();
      expect(t.startRun).not.toHaveBeenCalled();
    }
  });
});

describe("folder trigger allow-list", () => {
  it("allows a plain folder below home and refuses dotfolders, Library, outside and the home itself", async () => {
    const home = await makeTempDir("mokun-folder-home-");
    const at = (rel: string) => path.join(home, rel);
    expect(folderPathProblem(at("Documents/Inbox"), home)).toBeUndefined();
    expect(folderPathProblem(at(".config/app"), home)).toBe("hidden_folder");
    expect(folderPathProblem(at("work/.hidden/in"), home)).toBeUndefined();
    expect(folderPathProblem(at(".ssh/keys"), home)).toBe("system_folder");
    expect(folderPathProblem(at("Library/Mail"), home)).toBe("system_folder");
    expect(folderPathProblem(home, home)).toBe("too_broad");
    const elsewhere = await makeTempDir("mokun-folder-elsewhere-");
    expect(folderPathProblem(elsewhere, home)).toBe("outside_home");
  });

  it("allows subfolders of mounted volumes but not the volume itself", () => {
    const home = "/Users/someone";
    if (process.platform === "win32") return;
    expect(folderPathProblem("/mnt/backup/inbox", home)).toBeUndefined();
    expect(folderPathProblem("/media/someone/usb/in", home)).toBeUndefined();
    expect(folderPathProblem("/mnt/backup", home)).toBe("too_broad");
    expect(folderPathProblem("/mnt", home)).toBe("too_broad");
    expect(folderPathProblem("/opt/data", home)).toBe("outside_home");
  });

  it("re-checks the folder when a batch is handed over and drops the trigger if it became refused", async () => {
    const home = await makeTempDir("mokun-folder-recheck-");
    vi.stubEnv("HOME", home);
    const inbox = path.join(home, "Inbox");
    mkdirSync(inbox);
    const entry = {
      name: "intake",
      prompt: "p",
      source: "project",
      triggers: [{ kind: "folder", path: inbox }]
    } as unknown as AgentCatalogEntry;
    const feed = new FakeFeed();
    const startRun = vi.fn(async (_r: unknown): Promise<AgentRunStart> => ({
      status: "started",
      sessionId: "s"
    }));
    let diagnostics: AgentTriggerDiagnosticWire[] = [];
    const triggers = new AgentFolderTriggers({
      agents: () => [{ project: { projectId: "a", root: home }, entry }],
      home: (a) => a.project,
      startRun,
      paused: () => false,
      active: () => true,
      ledger: new AgentRunLedger(home),
      onDiagnostics: (list) => (diagnostics = list),
      feedFor: () => feed
    });
    triggers.sync();
    // The home moves: the watched folder now lies outside it, as a swapped link would.
    vi.stubEnv("HOME", path.join(home, "Inbox", "nested"));
    writeFileSync(path.join(inbox, "a.txt"), "x");
    feed.burst(["a.txt"]);
    await settle();
    expect(startRun).not.toHaveBeenCalled();
    expect(diagnostics[0]).toMatchObject({ code: "folder_outside_home", subject: inbox });
    expect(diagnostics[0]?.message).toContain("cannot be watched");
  });
});
