import { execFileSync } from "node:child_process";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

const sendComposer = vi.fn(async () => undefined);

vi.mock("./ipc-session-deps.js", () => ({
  openBackgroundSession: () => ({
    deps: { agentController: { sendComposer }, store: {} },
    release: () => undefined
  })
}));

vi.mock("./session-worktree-wiring.js", () => ({
  getEffectiveWorkspaceRoot: (_ctx: unknown, scope: { root: string }) => scope.root
}));

import type { FocusCell } from "./focus-cell.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { hostFocusCell } from "./focus-cell.js";
import { workbenchIpcDeps } from "./workbench-wiring.js";

describe("side task start", () => {
  it("hands the model-written prompt to the new chat as declared outside content", async () => {
    const ctx = {
      isChatMode: true,
      sessionHost: { get: () => undefined },
      doCreateSession: () => ({ sessionId: "side-1" }),
      ipcServer: { broadcastSessionListUpdated: () => undefined }
    } as unknown as GuiRuntimeContext;
    const result = await workbenchIpcDeps(ctx, hostFocusCell(ctx)).startSideTask({
      prompt: "Rename the orchard helper and update its callers.",
      fromSessionId: "origin-1"
    });
    expect(result).toEqual({ sessionId: "side-1" });
    expect(sendComposer).toHaveBeenCalledWith("Rename the orchard helper and update its callers.", {
      untrustedInput: { text: "Rename the orchard helper and update its callers." }
    });
  });
});

describe("git strip per view", () => {
  function repoOnBranch(branch: string): string {
    const root = makeTempDirSync("mokun-strip-");
    execFileSync("git", ["init", "-q", "-b", branch], { cwd: root });
    return root;
  }
  const cellShowing = (root: string): FocusCell =>
    ({
      audience: "phone",
      hasFocus: () => true,
      focused: () => ({ root }),
      onChange: () => () => {}
    }) as unknown as FocusCell;

  it("shows each view the repository of the chat it shows", async () => {
    const window = cellShowing(repoOnBranch("window-branch"));
    const phone = cellShowing(repoOnBranch("phone-branch"));
    const ctx = {
      isChatMode: false,
      sessionHost: { onActivityChange: () => () => {}, onFoldersChange: () => () => {} }
    } as unknown as GuiRuntimeContext;
    const windowDeps = workbenchIpcDeps(ctx, window);
    const phoneDeps = workbenchIpcDeps(ctx, phone);
    windowDeps.getGitStrip();
    phoneDeps.getGitStrip();

    await vi.waitFor(() => {
      expect(windowDeps.getGitStrip()?.branch).toBe("window-branch");
      expect(phoneDeps.getGitStrip()?.branch).toBe("phone-branch");
    });
  });

  it("follows the shown chat out of a discarded worktree", async () => {
    const scope = { root: repoOnBranch("chat-branch") };
    let foldersChanged = (): void => undefined;
    const ctx = {
      isChatMode: false,
      sessionHost: {
        onActivityChange: () => () => {},
        onFoldersChange: (listener: () => void) => {
          foldersChanged = listener;
          return () => {};
        }
      }
    } as unknown as GuiRuntimeContext;
    const cell = { ...cellShowing(scope.root), focused: () => scope } as unknown as FocusCell;
    const deps = workbenchIpcDeps(ctx, cell);
    deps.getGitStrip();
    await vi.waitFor(() => expect(deps.getGitStrip()?.branch).toBe("chat-branch"));

    scope.root = repoOnBranch("project-branch");
    foldersChanged();

    await vi.waitFor(() => expect(deps.getGitStrip()?.branch).toBe("project-branch"));
  });
});
