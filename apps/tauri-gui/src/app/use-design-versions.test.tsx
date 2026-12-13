// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { readDesignVersions, useDesignVersions } from "./use-design-versions.js";

describe("useDesignVersions", () => {
  it("lists a page's versions in its chat, shows one in the frame and restores it", async () => {
    const calls: Array<{ method: string; params: unknown; options?: unknown }> = [];
    const chatStore = {
      executeRaw: vi.fn(async (method: string, params?: unknown, options?: unknown) => {
        calls.push({ method, params, options });
        if (method === "listDesignPageVersions") {
          return {
            kind: "ok" as const,
            result: {
              success: true,
              versions: [
                {
                  runId: "r2",
                  label: "make it calmer",
                  startedAt: 2,
                  snapshotPath: "/c/r2/a.html"
                },
                { runId: "r1", label: "first draft", startedAt: 1 }
              ]
            }
          };
        }
        return { kind: "ok" as const, result: { success: true } };
      })
    };
    const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
    const { result } = renderHook(() => useDesignVersions({ chatStore: chatStore as never, page }));
    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.versions.map((v) => v.runId)).toEqual(["r2", "r1"]));
    expect(calls[0]).toEqual({
      method: "listDesignPageVersions",
      params: { ref: page.ref },
      options: { sessionId: "s2" }
    });
    // A run that created the page has nothing earlier to show.
    act(() => result.current.show(result.current.versions[1]!));
    expect(result.current.shown).toBeNull();
    // The frame loads the earlier version by its runId (`version=`), no navigation call.
    act(() => result.current.show(result.current.versions[0]!));
    expect(result.current.shown).toBe("r2");
    expect(result.current.shownVersion?.label).toBe("make it calmer");
    expect(calls.map((call) => call.method)).toEqual(["listDesignPageVersions"]);
    await act(async () => result.current.restore(result.current.versions[0]!));
    expect(calls).toContainEqual({
      method: "restoreDesignPageVersion",
      params: { ref: page.ref, runId: "r2" },
      options: { sessionId: "s2" }
    });
    expect(result.current.open).toBe(false);
    expect(result.current.shown).toBeNull();
  });

  it("shows the page as it was before a run from a tag, and reads the list so the banner can name it", async () => {
    const chatStore = {
      executeRaw: vi.fn(async (method: string) => ({
        kind: "ok" as const,
        result:
          method === "listDesignPageVersions"
            ? {
                success: true,
                versions: [
                  {
                    runId: "r9",
                    label: "make it calmer",
                    startedAt: 9,
                    snapshotPath: "/c/r9/a.html",
                    by: "mokun",
                    kind: "run"
                  }
                ]
              }
            : { success: true }
      }))
    };
    const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
    const { result } = renderHook(() => useDesignVersions({ chatStore: chatStore as never, page }));
    act(() => result.current.showRun("r9"));
    expect(result.current.shown).toBe("r9");
    await waitFor(() => expect(result.current.shownVersion?.label).toBe("make it calmer"));
    expect(result.current.shownVersion).toMatchObject({ by: "mokun", kind: "run" });
    act(() => result.current.showCurrent());
    expect(result.current.shown).toBeNull();
  });

  it("reads who changed a version tolerantly: absent or unknown fields leave the row as it was", () => {
    expect(
      readDesignVersions({
        versions: [
          { runId: "a", label: "x", by: "user", kind: "tweak" },
          { runId: "b", label: "y", by: "robot", kind: 7 },
          { runId: "c", label: "z" }
        ]
      })
    ).toEqual([
      { runId: "a", label: "x", startedAt: 0, by: "user", kind: "tweak" },
      { runId: "b", label: "y", startedAt: 0 },
      { runId: "c", label: "z", startedAt: 0 }
    ]);
  });

  it("says it is loading, reads the list fresh on every open and keeps no stale list", async () => {
    const answers: Array<(value: unknown) => void> = [];
    const chatStore = {
      executeRaw: vi.fn(
        () =>
          new Promise((resolve) => {
            answers.push(resolve);
          })
      )
    };
    const page = { sessionId: "s1", ref: "artifacts/a/a.html" };
    const { result } = renderHook(() => useDesignVersions({ chatStore: chatStore as never, page }));
    act(() => result.current.toggle());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(answers).toHaveLength(1));
    await act(async () =>
      answers[0]!({
        kind: "ok",
        result: { success: true, versions: [{ runId: "r1", label: "first", startedAt: 1 }] }
      })
    );
    expect(result.current.loading).toBe(false);
    expect(result.current.versions).toHaveLength(1);

    act(() => result.current.close());
    act(() => result.current.toggle());
    expect(result.current.loading, "reopening reads again").toBe(true);
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () =>
      answers[1]!({
        kind: "ok",
        result: { success: true, versions: [{ runId: "r2", label: "second", startedAt: 2 }] }
      })
    );
    expect(result.current.versions.map((v) => v.runId)).toEqual(["r2"]);
  });

  it("never lists the versions of the page it was opened on under another page", async () => {
    const lands: Array<(value: unknown) => void> = [];
    const chatStore = {
      executeRaw: vi.fn(
        () =>
          new Promise((resolve) => {
            lands.push(resolve);
          })
      )
    };
    const hook = renderHook(
      (props: { ref: string }) =>
        useDesignVersions({
          chatStore: chatStore as never,
          page: { sessionId: "s1", ref: props.ref }
        }),
      { initialProps: { ref: "artifacts/a/a.html" } }
    );
    act(() => hook.result.current.toggle());
    await waitFor(() => expect(chatStore.executeRaw).toHaveBeenCalled());
    hook.rerender({ ref: "artifacts/a/b.html" });
    await act(async () =>
      lands[0]!({
        kind: "ok",
        result: {
          success: true,
          versions: [{ runId: "other-page", label: "x", startedAt: 1, snapshotPath: "/x" }]
        }
      })
    );
    expect(lands, "the panel did not stay open on the new page").toHaveLength(1);
    expect(hook.result.current.versions).toEqual([]);
    act(() => hook.result.current.show({ runId: "other-page", label: "x", startedAt: 1 }));
    expect(hook.result.current.open).toBe(false);
    expect(hook.result.current.shownVersion).toBeNull();
  });

  it("keeps naming the shown version when a later re-read of the list fails", async () => {
    let healthy = true;
    const chatStore = {
      executeRaw: vi.fn(async () =>
        healthy
          ? {
              kind: "ok" as const,
              result: {
                success: true,
                versions: [
                  { runId: "r2", label: "calmer", startedAt: 2, snapshotPath: "/c/a.html" }
                ]
              }
            }
          : { kind: "error" as const, message: "offline" }
      )
    };
    const page = { sessionId: "s1", ref: "artifacts/a/a.html", modifiedAt: 1 };
    const { result, rerender } = renderHook(() =>
      useDesignVersions({ chatStore: chatStore as never, page })
    );
    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.versions).toHaveLength(1));
    act(() => result.current.show(result.current.versions[0]!));
    expect(result.current.shownVersion?.runId).toBe("r2");

    // The next read of the list fails; the frame still shows the version.
    healthy = false;
    act(() => result.current.close());
    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.error).toBe("offline"));
    expect(result.current.shown).toBe("r2");
    expect(result.current.shownVersion?.label).toBe("calmer");
    rerender();
  });

  it("restores once while a restore is on its way, and shows a refusal until dismissed", async () => {
    let finish: (value: unknown) => void = () => undefined;
    const chatStore = {
      executeRaw: vi.fn((method: string) =>
        method === "restoreDesignPageVersion"
          ? new Promise((resolve) => {
              finish = resolve;
            })
          : Promise.resolve({ kind: "ok", result: { success: true, versions: [] } })
      )
    };
    const page = { sessionId: "s1", ref: "artifacts/a/a.html" };
    const { result } = renderHook(() => useDesignVersions({ chatStore: chatStore as never, page }));
    const version = { runId: "r1", label: "first", startedAt: 1, snapshotPath: "/s" };
    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current.restore(version);
    });
    act(() => void result.current.restore(version));
    expect(result.current.restoring).toBe(true);
    expect(
      chatStore.executeRaw.mock.calls.filter((call) => call[0] === "restoreDesignPageVersion")
    ).toHaveLength(1);
    await act(async () => {
      finish({
        kind: "ok",
        result: { success: false, code: "version_unavailable", error: "That version is gone" }
      });
      await first;
    });
    expect(result.current.restoring).toBe(false);
    expect(result.current.error).toBe("That version is gone");
    act(() => result.current.dismissError());
    expect(result.current.error).toBeNull();
  });

  it("reads the list while its owner says so (the page panel's History tab), not by its own toggle", async () => {
    const executeRaw = vi.fn(async () => ({
      kind: "ok" as const,
      result: { success: true, versions: [{ runId: "r1", label: "first", startedAt: 1 }] }
    }));
    const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
    const chatStore = { executeRaw };
    const { result, rerender } = renderHook(
      (props: { listing: boolean }) =>
        useDesignVersions({ chatStore: chatStore as never, page, listing: props.listing }),
      { initialProps: { listing: false } }
    );
    expect(result.current.open).toBe(false);
    expect(executeRaw).not.toHaveBeenCalled();
    rerender({ listing: true });
    expect(result.current.open).toBe(true);
    await waitFor(() => expect(result.current.versions.map((v) => v.runId)).toEqual(["r1"]));
    expect(executeRaw).toHaveBeenCalledTimes(1);
    // The owner's word wins over the hook's own toggle.
    act(() => result.current.close());
    expect(result.current.open).toBe(true);
  });
});
