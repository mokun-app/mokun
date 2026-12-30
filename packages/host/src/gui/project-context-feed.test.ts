// The focused chat's explorers follow two feeds: its project and its working folder.
import fs from "node:fs";
import path from "node:path";
import { defaultSettings, workspaceChangeFeed, type AppSettings } from "@mokun/runtime";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hostFocusCell, type FocusCell } from "./focus-cell.js";
import { ProjectContexts } from "@mokun/runtime";
import {
  focusedFilesRevision,
  followFocusedProjectFeed,
  notifyProjectFilesChanged
} from "./project-feed.js";

const SETTLE_MS = 500;

function boot() {
  const base = makeTempDirSync("mokun-feed-");
  const project = path.join(base, "project");
  const folderA = path.join(base, "folder-a");
  const folderB = path.join(base, "folder-b");
  for (const dir of [project, folderA, folderB]) fs.mkdirSync(dir);
  const host = {
    configDir: path.join(base, "config"),
    isChatMode: false,
    settings: { ...defaultSettings } as AppSettings
  };
  const scope = {
    workingFolder: null as string | null,
    workspaceOverride: undefined,
    controller: { workspaceRoot: project }
  };
  const focusListeners = new Set<() => void>();
  const folderListeners = new Set<() => void>();
  const sessionHost = {
    hasFocus: () => true,
    get focused() {
      return scope;
    },
    liveScopes: () => [scope],
    onFocusChange: (listener: () => void) => {
      focusListeners.add(listener);
      return () => focusListeners.delete(listener);
    },
    onFoldersChange: (listener: () => void) => {
      folderListeners.add(listener);
      return () => folderListeners.delete(listener);
    }
  };
  const ctx = {
    isChatMode: false,
    workspaceRoot: project,
    projects: new ProjectContexts(host, project),
    sessionHost
  } as never;
  const attach = (folder: string | null) => {
    scope.workingFolder = folder;
    for (const listener of folderListeners) listener();
  };
  const workIn = (root: string) => {
    scope.controller.workspaceRoot = root;
    for (const listener of folderListeners) listener();
  };
  return { ctx, project, folderA, folderB, attach, workIn, folderListeners };
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("focused explorer feeds", () => {
  it("folds the working folder's revision into the project's, so either moves it", async () => {
    const { ctx, project, folderA, attach } = boot();
    attach(folderA);
    const stop = followFocusedProjectFeed(ctx, hostFocusCell(ctx), () => {});
    const before = focusedFilesRevision(ctx, hostFocusCell(ctx));

    workspaceChangeFeed(folderA).notifyChanged(["notes.md"]);
    await settle();
    const afterFolder = focusedFilesRevision(ctx, hostFocusCell(ctx));
    expect(afterFolder).not.toBe(before);

    workspaceChangeFeed(project).notifyChanged(["src/a.ts"]);
    await settle();
    expect(focusedFilesRevision(ctx, hostFocusCell(ctx))).not.toBe(afterFolder);
    stop();
  });

  it("tells the listener when the working folder settles", async () => {
    const { ctx, folderA, attach } = boot();
    attach(folderA);
    const listener = vi.fn();
    const stop = followFocusedProjectFeed(ctx, hostFocusCell(ctx), listener);
    workspaceChangeFeed(folderA).notifyChanged(["notes.md"]);
    await settle();
    // The real watcher may add late events of its own: at least one settle.
    expect(listener).toHaveBeenCalled();
    stop();
  });

  it("rebinds when the chat's working folder changes, and drops the old feed", async () => {
    const { ctx, project, folderA, folderB, attach } = boot();
    attach(folderA);
    const listener = vi.fn();
    const stop = followFocusedProjectFeed(ctx, hostFocusCell(ctx), listener);

    attach(folderB);
    expect(listener).toHaveBeenCalledOnce();
    expect(workspaceChangeFeed(folderA).subscriberCount).toBe(0);
    expect(workspaceChangeFeed(folderB).subscriberCount).toBe(1);

    attach(null);
    expect(workspaceChangeFeed(folderB).subscriberCount).toBe(0);
    stop();
    expect(workspaceChangeFeed(project).subscriberCount).toBe(0);
  });

  it("does not rebind (nor notify) for a change that leaves the roots alone", () => {
    const { ctx, folderA, attach } = boot();
    attach(folderA);
    const listener = vi.fn();
    const stop = followFocusedProjectFeed(ctx, hostFocusCell(ctx), listener);
    attach(folderA);
    expect(listener).not.toHaveBeenCalled();
    stop();
  });

  it("settles the working folder's feed for a write inside it", async () => {
    const { ctx, folderA, attach } = boot();
    attach(folderA);
    const listener = vi.fn();
    const stop = followFocusedProjectFeed(ctx, hostFocusCell(ctx), listener);
    notifyProjectFilesChanged(ctx, [path.join(folderA, "docs", "new.md")]);
    await settle();
    // The real watcher may add late events of its own: at least one settle.
    expect(listener).toHaveBeenCalled();
    stop();
  });

  it("follows the working copy a code chat was moved to, and leaves it again", async () => {
    const { ctx, project, folderA, workIn } = boot();
    const listener = vi.fn();
    const stop = followFocusedProjectFeed(ctx, hostFocusCell(ctx), listener);
    workIn(folderA);
    expect(listener).toHaveBeenCalledOnce();
    const before = focusedFilesRevision(ctx, hostFocusCell(ctx));

    notifyProjectFilesChanged(ctx, [path.join(folderA, "src", "a.ts")]);
    await settle();
    expect(focusedFilesRevision(ctx, hostFocusCell(ctx))).not.toBe(before);

    workIn(project);
    expect(workspaceChangeFeed(folderA).subscriberCount).toBe(0);
    stop();
  });

  it("follows the chat a view shows, not the window's focus", async () => {
    const { ctx, project, folderA, folderB, attach } = boot();
    attach(folderA);
    const cellShowing = (workingFolder: string | null) =>
      ({
        audience: "phone",
        hasFocus: () => true,
        focused: () => ({
          workingFolder,
          workspaceOverride: undefined,
          controller: { workspaceRoot: project }
        }),
        onChange: () => () => {}
      }) as unknown as FocusCell;
    const phone = cellShowing(folderB);
    // The project is common to every view and its real watcher may add late
    // events of its own, so only the folder's share of the revision is compared.
    const folderShare = () =>
      focusedFilesRevision(ctx, phone) - focusedFilesRevision(ctx, cellShowing(null));
    const listener = vi.fn();
    const stop = followFocusedProjectFeed(ctx, phone, listener);
    const before = folderShare();

    workspaceChangeFeed(folderA).notifyChanged(["window-only.md"]);
    await settle();
    expect(folderShare()).toBe(before);

    workspaceChangeFeed(folderB).notifyChanged(["phone-chat.md"]);
    await settle();
    expect(folderShare()).not.toBe(before);
    expect(listener).toHaveBeenCalled();
    stop();
  });
});
