import { existsSync } from "node:fs";
import { mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  emptyWorkplan,
  loadWorkplan,
  loadWorkplanOutcome,
  saveWorkplan,
  workplanPath
} from "./store.js";
import { ensureWorkplanForSubmit } from "./migrate.js";
import { activeWorkplanEpoch, removeSessionTaskState, sessionTaskStateDir } from "./store.js";
import { makeTempDir } from "@mokun/core/test-support";
import { mokunConfigDir } from "../../tools/document/config-dir.js";
import { restoredWorkplansDir, sweepStaleRestoredWorkplans } from "./restored-workplans.js";

/** Single-conversation plan location (the pre-session path). */
const scopeOf = (workspaceRoot: string) => ({ workspaceRoot, sessionId: "" });

let root: string | undefined;

afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
  root = undefined;
});

async function writePayload(payload: unknown): Promise<string> {
  root = await makeTempDir("mokun-workplan-store-");
  const file = path.join(root, ".mokun", "workplan.json");
  await writeFile(file, JSON.stringify(payload), "utf8").catch(
    async (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      const { mkdir } = await import("node:fs/promises");
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(payload), "utf8");
    }
  );
  return root;
}

/** A plan as the store writes it: envelope 3 around inner schema 2. */
const stored = (workplan: Record<string, unknown>) => ({
  schemaVersion: 3,
  data: { schemaVersion: 2, ...workplan }
});

const validEpoch = {
  id: "epoch-1",
  goal: "goal",
  openedAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  status: "active",
  steps: [{ id: "step-1", title: "step", requirements: [] }],
  layout: [],
  conventions: []
};

describe("workplan loader validation", () => {
  it.each([
    { epochs: [{}] },
    { epochs: [null] },
    { epochs: [{ ...validEpoch, steps: null }] },
    { epochs: [{ ...validEpoch, status: "unknown" }] },
    { epochs: [{ ...validEpoch, steps: [{ id: "s", title: "s", requirements: [{ id: "r" }] }] }] }
  ])("reports malformed nested payload %# as corrupt without throwing", async (shape) => {
    const workspace = await writePayload(stored({ activeEpochId: null, ...shape }));
    await expect(loadWorkplanOutcome(scopeOf(workspace))).resolves.toEqual({ state: "corrupt" });
  });

  it("loads a valid payload through the real loader", async () => {
    const workspace = await writePayload(
      stored({ activeEpochId: "epoch-1", epochs: [validEpoch] })
    );
    await expect(loadWorkplan(scopeOf(workspace))).resolves.toMatchObject({
      schemaVersion: 2,
      activeEpochId: "epoch-1"
    });
  });

  it("accepts a stored step that still carries a retired scopeEnforcement value", async () => {
    const step = { id: "s", title: "s", requirements: [], scopeEnforcement: "anything" };
    const workspace = await writePayload(
      stored({ activeEpochId: "epoch-1", epochs: [{ ...validEpoch, steps: [step] }] })
    );
    await expect(loadWorkplan(scopeOf(workspace))).resolves.toMatchObject({
      activeEpochId: "epoch-1"
    });
  });
});

// --- CQR-01: distinguishing load outcome covers the new branches ------------

describe("workplan store distinguishing outcome (CQR-01)", () => {
  it("reports missing for an absent store", async () => {
    const workspace = await makeTempDir("mokun-workplan-outcome-");
    try {
      await expect(loadWorkplanOutcome(scopeOf(workspace))).resolves.toEqual({ state: "missing" });
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  it("reports incompatible newer-schema without touching the file", async () => {
    const workspace = await writePayload({ schemaVersion: 99, data: { future: true } });
    const outcome = await loadWorkplanOutcome(scopeOf(workspace));
    expect(outcome).toEqual({ state: "incompatible", reason: "newer-schema" });
    const raw = await readFile(path.join(workspace, ".mokun", "workplan.json"), "utf8");
    expect(raw).toContain('"schemaVersion":99');
  });

  it("reports an older envelope as unsupported-legacy without touching the file", async () => {
    const workspace = await writePayload({
      schemaVersion: 2,
      data: { schemaVersion: 2, activeEpochId: null, epochs: [validEpoch] }
    });
    const outcome = await loadWorkplanOutcome(scopeOf(workspace));
    expect(outcome).toEqual({ state: "incompatible", reason: "unsupported-legacy" });
    const raw = await readFile(path.join(workspace, ".mokun", "workplan.json"), "utf8");
    expect(raw).toContain('"schemaVersion":2');
  });

  it("reports io when the store path is a directory", async () => {
    const workspace = await makeTempDir("mokun-workplan-outcome-io-");
    try {
      const dir = path.join(workspace, ".mokun", "workplan.json");
      await mkdir(dir, { recursive: true });
      const outcome = await loadWorkplanOutcome(scopeOf(workspace));
      expect(outcome.state).toBe("io");
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  it("reports corrupt for a malformed payload", async () => {
    const workspace = await makeTempDir("mokun-workplan-outcome-corrupt-");
    try {
      const file = path.join(workspace, ".mokun", "workplan.json");
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, "{not json", "utf8");
      await expect(loadWorkplanOutcome(scopeOf(workspace))).resolves.toEqual({ state: "corrupt" });
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });
});

describe("per-conversation workplans (concurrent chats in one checkout)", () => {
  it("a new request in one chat never supersedes another chat's active epoch", async () => {
    const root = await makeTempDir("mokun-workplan-sessions-");
    const chatA = { workspaceRoot: root, sessionId: "chat-a" };
    const chatB = { workspaceRoot: root, sessionId: "chat-b" };

    await ensureWorkplanForSubmit(chatA, "build the login page");
    await ensureWorkplanForSubmit(chatB, "add dark mode to settings");

    const planA = await loadWorkplan(chatA);
    const planB = await loadWorkplan(chatB);
    expect(activeWorkplanEpoch(planA!)?.goal).toBe("build the login page");
    expect(activeWorkplanEpoch(planB!)?.goal).toBe("add dark mode to settings");
    expect(workplanPath(chatA)).not.toBe(workplanPath(chatB));
  });

  it("the first chat adopts a pre-session project plan; later chats start empty", async () => {
    const root = await makeTempDir("mokun-workplan-legacy-");
    const legacy = { workspaceRoot: root, sessionId: "" };
    const seeded = await ensureWorkplanForSubmit(legacy, "migrate the API");
    expect(activeWorkplanEpoch(seeded)?.goal).toBe("migrate the API");

    const first = await loadWorkplan({ workspaceRoot: root, sessionId: "chat-a" });
    expect(activeWorkplanEpoch(first!)?.goal).toBe("migrate the API");
    // Moved, not copied: the project path is gone and a second chat starts empty.
    expect(await loadWorkplan(legacy)).toBeNull();
    expect(await loadWorkplan({ workspaceRoot: root, sessionId: "chat-b" })).toBeNull();
    await saveWorkplan({ workspaceRoot: root, sessionId: "chat-b" }, emptyWorkplan());
    expect(
      activeWorkplanEpoch((await loadWorkplan({ workspaceRoot: root, sessionId: "chat-a" }))!)?.goal
    ).toBe("migrate the API");
  });
});

describe("removeSessionTaskState", () => {
  it("removes only that conversation's folder and never the legacy root plan", async () => {
    const workspace = await makeTempDir("mokun-workplan-cleanup-");
    for (const sid of ["chat-a", "chat-b"]) {
      await mkdir(sessionTaskStateDir(workspace, sid), { recursive: true });
      await writeFile(path.join(sessionTaskStateDir(workspace, sid), "workplan.json"), "{}");
    }
    await writeFile(path.join(workspace, ".mokun", "workplan.json"), "{}");

    removeSessionTaskState(workspace, "chat-a");
    removeSessionTaskState(workspace, "");

    expect(existsSync(sessionTaskStateDir(workspace, "chat-a"))).toBe(false);
    expect(existsSync(sessionTaskStateDir(workspace, "chat-b"))).toBe(true);
    expect(existsSync(path.join(workspace, ".mokun", "workplan.json"))).toBe(true);
  });

  it("leaves a symlinked session folder alone", async () => {
    const workspace = await makeTempDir("mokun-workplan-cleanup-link-");
    const outside = await makeTempDir("mokun-workplan-cleanup-outside-");
    await mkdir(path.join(workspace, ".mokun", "sessions"), { recursive: true });
    await symlink(outside, sessionTaskStateDir(workspace, "chat-a"));
    removeSessionTaskState(workspace, "chat-a");
    expect(existsSync(outside)).toBe(true);
    expect(existsSync(sessionTaskStateDir(workspace, "chat-a"))).toBe(true);
  });
});

describe("workplans staged by a backup restore", () => {
  afterEach(() => vi.unstubAllEnvs());

  async function stage(project: string, recordedRoot: string, sessionId: string) {
    const home = await makeTempDir("mokun-workplan-home-");
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    const dir = restoredWorkplansDir(mokunConfigDir(), path.resolve(project));
    const file = path.join(dir, ".mokun", "sessions", sessionId, "workplan.json");
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(stored({ ...emptyWorkplan() })), "utf8");
    await writeFile(path.join(dir, "root.json"), JSON.stringify({ root: recordedRoot }), "utf8");
    return { home, dir, file };
  }

  it("moves a staged plan in when a conversation opens the folder it belongs to, once", async () => {
    root = await makeTempDir("mokun-workplan-store-");
    const staged = await stage(root, root, "chat-a");
    const scope = { workspaceRoot: root, sessionId: "chat-a" };
    try {
      expect(await loadWorkplan(scope)).toEqual(emptyWorkplan());
      expect(existsSync(workplanPath(scope))).toBe(true);
      expect(existsSync(staged.dir)).toBe(false);
    } finally {
      await rm(staged.home, { recursive: true, force: true });
    }
  });

  it("leaves a plan staged for another folder, and an invalid one, alone", async () => {
    root = await makeTempDir("mokun-workplan-store-");
    const staged = await stage(root, path.join(root, "elsewhere"), "chat-a");
    try {
      await loadWorkplan({ workspaceRoot: root, sessionId: "chat-a" });
      expect(existsSync(path.join(root, ".mokun", "sessions", "chat-a", "workplan.json"))).toBe(
        false
      );
      expect(existsSync(staged.file)).toBe(true);

      await writeFile(path.join(staged.dir, "root.json"), JSON.stringify({ root }), "utf8");
      await writeFile(staged.file, JSON.stringify({ not: "a plan" }), "utf8");
      await loadWorkplan({ workspaceRoot: root, sessionId: "chat-a" });
      expect(existsSync(path.join(root, ".mokun", "sessions", "chat-a", "workplan.json"))).toBe(
        false
      );
    } finally {
      await rm(staged.home, { recursive: true, force: true });
    }
  });

  it("adopts a plan when the folder is opened under a symlinked spelling", async () => {
    root = await makeTempDir("mokun-workplan-store-");
    const staged = await stage(root, root, "chat-a");
    const alias = `${root}-alias`;
    await symlink(root, alias);
    try {
      expect(await loadWorkplan({ workspaceRoot: alias, sessionId: "chat-a" })).toEqual(
        emptyWorkplan()
      );
      expect(existsSync(staged.file)).toBe(false);
    } finally {
      await rm(alias, { force: true });
      await rm(staged.home, { recursive: true, force: true });
    }
  });

  it("sweeps staged folders of a restore older than the retention, keeps recent ones", async () => {
    root = await makeTempDir("mokun-workplan-store-");
    const staged = await stage(root, root, "chat-a");
    try {
      const configDir = mokunConfigDir();
      sweepStaleRestoredWorkplans(configDir, Date.now());
      expect(existsSync(staged.dir)).toBe(true);
      sweepStaleRestoredWorkplans(configDir, Date.now() + 365 * 24 * 60 * 60 * 1000);
      expect(existsSync(staged.dir)).toBe(false);
    } finally {
      await rm(staged.home, { recursive: true, force: true });
    }
  });
});
