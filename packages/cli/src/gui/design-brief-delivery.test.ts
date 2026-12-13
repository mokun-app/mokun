import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { IpcServerDeps } from "@mokun/runtime";

import { createChatProject } from "./chat-project-admin.js";
import { findChatProject } from "./chat-project-index.js";
import {
  addPendingBriefFile,
  deliverPendingBrief,
  openChatProjectById
} from "./design-brief-delivery.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fakeDeps(messages: unknown[] = [], admitFile?: (path: string) => string) {
  const applyNotice = vi.fn();
  const admitted: string[] = [];
  const deps = {
    store: { getState: () => ({ messages, sessionId: "s1" }), applyNotice },
    attachments: {
      admit: vi.fn(async (input: { path: string }) => {
        admitted.push(input.path);
        return { id: admitFile ? admitFile(input.path) : `att-${admitted.length}` };
      })
    }
  } as unknown as IpcServerDeps;
  return { deps, applyNotice, admitted };
}

function project(brief?: string) {
  const configDir = makeTempDirSync("mokun-brief-");
  dirs.push(configDir);
  const created = createChatProject(configDir, {
    name: "Fitness",
    ...(brief !== undefined ? { brief } : {})
  });
  return { configDir, created };
}

describe("deliverPendingBrief", () => {
  it("sends the brief once through the client send path and clears it", async () => {
    const { configDir, created } = project("  Onboarding, calm  ");
    expect(findChatProject(configDir, created.id)?.pendingBrief).toBe("Onboarding, calm");
    const admit = vi.fn(async () => ({ success: true, queued: false }));
    const { deps } = fakeDeps();

    const result = await deliverPendingBrief({
      configDir,
      workspaceRoot: `${created.workspaceRoot}/`,
      deps,
      admit
    });
    expect(result).toEqual({ status: "sent" });
    expect(admit).toHaveBeenCalledWith(
      deps,
      { text: "Onboarding, calm", clientMessageId: `project-brief:${created.id}` },
      undefined
    );
    expect(findChatProject(configDir, created.id)?.pendingBrief).toBeNull();
    // A second connection finds nothing to send.
    expect(
      await deliverPendingBrief({ configDir, workspaceRoot: created.workspaceRoot, deps, admit })
    ).toEqual({ status: "none" });
    expect(admit).toHaveBeenCalledTimes(1);
  });

  it("keeps a refused brief for the next connection and says why in the chat", async () => {
    const { configDir, created } = project("Brand site");
    const { deps, applyNotice } = fakeDeps();
    const result = await deliverPendingBrief({
      configDir,
      workspaceRoot: created.workspaceRoot,
      deps,
      admit: async () => ({ success: false, reason: "model offline" })
    });
    expect(result).toEqual({ status: "failed", reason: "model offline" });
    expect(applyNotice).toHaveBeenCalledWith("start_failed", {
      source: "brief",
      detail: "model offline"
    });
    expect(findChatProject(configDir, created.id)?.pendingBrief).toBe("Brand site");
  });

  it("clears a brief whose own message is already in the chat", async () => {
    const { configDir, created } = project("Deck");
    const admit = vi.fn();
    const result = await deliverPendingBrief({
      configDir,
      workspaceRoot: created.workspaceRoot,
      deps: fakeDeps([
        { role: "system", text: "n" },
        { role: "user", text: "Deck" }
      ]).deps,
      admit
    });
    expect(result).toEqual({ status: "already-sent" });
    expect(admit).not.toHaveBeenCalled();
    expect(findChatProject(configDir, created.id)?.pendingBrief).toBeNull();
  });

  it("keeps the brief waiting while the open chat holds other conversation", async () => {
    const { configDir, created } = project("Deck");
    const admit = vi.fn();
    const result = await deliverPendingBrief({
      configDir,
      workspaceRoot: created.workspaceRoot,
      deps: fakeDeps([{ role: "user", text: "something else" }]).deps,
      admit
    });
    expect(result).toEqual({ status: "none" });
    expect(admit).not.toHaveBeenCalled();
    expect(findChatProject(configDir, created.id)?.pendingBrief).toBe("Deck");
  });

  it("delivers on the next connection after a failed first delivery left a notice", async () => {
    const { configDir, created } = project("Brand site");
    // The failed delivery's own notice is a system row in the chat.
    const messages = [{ role: "system", text: "start_failed" }];
    const { deps } = fakeDeps(messages);
    const refused = await deliverPendingBrief({
      configDir,
      workspaceRoot: created.workspaceRoot,
      deps,
      admit: async () => ({ success: false, reason: "model offline" })
    });
    expect(refused.status).toBe("failed");
    const admit = vi.fn(async () => ({ success: true, queued: false }));
    expect(
      await deliverPendingBrief({ configDir, workspaceRoot: created.workspaceRoot, deps, admit })
    ).toEqual({ status: "sent" });
    expect(admit).toHaveBeenCalledTimes(1);
    expect(findChatProject(configDir, created.id)?.pendingBrief).toBeNull();
  });

  it("sends into the chat it started with when focus moves during the delivery", async () => {
    const { configDir, created } = project("Deck");
    const stores = {
      s1: { getState: () => ({ messages: [], sessionId: "s1" }), applyNotice: vi.fn() },
      s2: { getState: () => ({ messages: [], sessionId: "s2" }), applyNotice: vi.fn() }
    };
    let focused: "s1" | "s2" = "s1";
    const live = new Set(["s1", "s2"]);
    const deps = {
      get store() {
        return stores[focused];
      },
      sessionDeps: (id: "s1" | "s2") => (live.has(id) ? { store: stores[id] } : null),
      attachments: undefined
    } as unknown as IpcServerDeps;
    const admit = vi.fn(async (pinned: IpcServerDeps) => {
      expect(pinned.store).toBe(stores.s1);
      return { success: true, queued: false };
    });
    const pending = deliverPendingBrief({
      configDir,
      workspaceRoot: created.workspaceRoot,
      deps,
      admit: admit as never
    });
    focused = "s2";
    expect(await pending).toEqual({ status: "sent" });
    expect(admit).toHaveBeenCalledTimes(1);

    const { configDir: other, created: second } = project("Deck");
    focused = "s1";
    live.delete("s1");
    const gone = vi.fn();
    expect(
      await deliverPendingBrief({
        configDir: other,
        workspaceRoot: second.workspaceRoot,
        deps,
        sessionId: "s1",
        admit: gone
      })
    ).toEqual({ status: "none" });
    expect(gone).not.toHaveBeenCalled();
    expect(findChatProject(other, second.id)?.pendingBrief).toBe("Deck");
  });

  it("does nothing for a project created without a brief or another root", async () => {
    const { configDir, created } = project();
    const admit = vi.fn();
    const { deps } = fakeDeps();
    expect(
      await deliverPendingBrief({ configDir, workspaceRoot: created.workspaceRoot, deps, admit })
    ).toEqual({ status: "none" });
    expect(
      await deliverPendingBrief({ configDir, workspaceRoot: "/elsewhere", deps, admit })
    ).toEqual({ status: "none" });
    expect(admit).not.toHaveBeenCalled();
  });

  it("keeps files for the brief in the project and admits them with it", async () => {
    const { configDir, created } = project("Use this screenshot");
    const source = path.join(makeTempDirSync("mokun-brief-src-"), "screen.png");
    writeFileSync(source, "png");
    expect(addPendingBriefFile(configDir, created.id, { path: source })).toEqual({ success: true });
    expect(
      addPendingBriefFile(configDir, created.id, {
        data: Buffer.from("notes").toString("base64"),
        filename: "notes.md"
      })
    ).toEqual({ success: true });
    expect(addPendingBriefFile(configDir, "nope", { path: source })).toMatchObject({
      success: false,
      code: "project_not_found"
    });
    expect(addPendingBriefFile(configDir, created.id, { path: path.dirname(source) })).toEqual({
      success: false,
      code: "choose_file",
      error: "Choose a file."
    });
    expect(addPendingBriefFile(configDir, created.id, {})).toMatchObject({
      code: "invalid_params"
    });
    const kept = findChatProject(configDir, created.id)?.pendingBriefFiles ?? [];
    expect(kept).toHaveLength(2);
    expect(kept.every((file) => file.startsWith(created.workspaceRoot) && existsSync(file))).toBe(
      true
    );

    const { deps, admitted } = fakeDeps();
    const admit = vi.fn(async () => ({ success: true, queued: false }));
    await deliverPendingBrief({ configDir, workspaceRoot: created.workspaceRoot, deps, admit });
    expect(admitted).toEqual(kept);
    expect(admit).toHaveBeenCalledWith(
      deps,
      expect.objectContaining({ text: "Use this screenshot", attachments: ["att-1", "att-2"] }),
      undefined
    );
    expect(findChatProject(configDir, created.id)?.pendingBriefFiles).toBeNull();
  });

  it("answers a brief file the project folder cannot take, and an unknown project, with codes", async () => {
    const { configDir, created } = project("Use this note");
    mkdirSync(path.join(created.workspaceRoot, ".mokun"), { recursive: true });
    writeFileSync(path.join(created.workspaceRoot, ".mokun", "brief"), "in the way");
    expect(
      addPendingBriefFile(configDir, created.id, {
        data: Buffer.from("notes").toString("base64"),
        filename: "notes.md"
      })
    ).toMatchObject({ success: false, code: "attach_failed" });
    expect(findChatProject(configDir, created.id)?.pendingBriefFiles ?? []).toHaveLength(0);

    const { deps } = fakeDeps();
    const doOpenChatProject = vi.fn();
    expect(
      await openChatProjectById({ configDir, doOpenChatProject }, deps, { projectId: "nope" })
    ).toMatchObject({ success: false, code: "project_not_found" });
    expect(doOpenChatProject).not.toHaveBeenCalled();
  });
});
