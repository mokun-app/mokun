import { describe, expect, it, vi } from "vitest";
import { commitPreparedMemoryInjectionToHistory } from "./memory-history-commit.js";
import type { MemoryContextInjector } from "../../memory/memory-context-injector.js";

function mockInjector(overrides: Partial<MemoryContextInjector> = {}): MemoryContextInjector {
  return {
    hasPreparedSnapshot: vi.fn(() => true),
    prepareSubmit: vi.fn(async () => "prepared"),
    prepareForSubmit: vi.fn(async () => {}),
    buildInjectionMessage: vi.fn(() => ({
      success: true,
      memoryCount: 1,
      tokenEstimate: 10,
      categoriesIncluded: ["preference"],
      systemMessage: "[MEMORY] user prefers tabs"
    })),
    getPreparedQuery: vi.fn(() => "continue\nwhat about the other one?"),
    indexNotice: vi.fn(() => undefined),
    ...overrides
  } as unknown as MemoryContextInjector;
}

const hasSystemNotice = (): boolean => false;

describe("memory-history-commit (R7)", () => {
  it("commits a prepared snapshot via addSystemNoticeOnce without retrieving", async () => {
    const addSystemNoticeOnce = vi.fn(() => true);
    const memoryInjector = mockInjector();

    const committed = await commitPreparedMemoryInjectionToHistory({
      memoryInjector,
      addSystemNoticeOnce,
      hasSystemNotice
    });

    expect(committed).toBe(true);
    expect(memoryInjector.prepareForSubmit).not.toHaveBeenCalled();
    expect(memoryInjector.prepareSubmit).not.toHaveBeenCalled();
    expect(addSystemNoticeOnce).toHaveBeenCalledWith("[MEMORY] user prefers tabs");
  });

  it("skips empty injections", async () => {
    const addSystemNoticeOnce = vi.fn(() => true);
    const memoryInjector = mockInjector({
      buildInjectionMessage: vi.fn(() => ({
        success: true,
        memoryCount: 0,
        tokenEstimate: 0,
        categoriesIncluded: []
      }))
    });

    expect(
      await commitPreparedMemoryInjectionToHistory({
        memoryInjector,
        addSystemNoticeOnce,
        hasSystemNotice
      })
    ).toBe(false);
    expect(addSystemNoticeOnce).not.toHaveBeenCalled();
  });

  it("fails closed when no prepared snapshot exists", async () => {
    const addSystemNoticeOnce = vi.fn(() => true);
    const memoryInjector = mockInjector({
      hasPreparedSnapshot: vi.fn(() => false)
    });

    expect(
      await commitPreparedMemoryInjectionToHistory({
        memoryInjector,
        addSystemNoticeOnce,
        hasSystemNotice
      })
    ).toBe(false);
    expect(memoryInjector.prepareSubmit).not.toHaveBeenCalled();
    expect(addSystemNoticeOnce).not.toHaveBeenCalled();
  });

  it("duplicate commit is idempotent and does not retrieve", async () => {
    const addSystemNoticeOnce = vi.fn(() => true);
    const memoryInjector = mockInjector();

    await commitPreparedMemoryInjectionToHistory({
      memoryInjector,
      addSystemNoticeOnce,
      hasSystemNotice
    });
    await commitPreparedMemoryInjectionToHistory({
      memoryInjector,
      addSystemNoticeOnce,
      hasSystemNotice
    });

    expect(memoryInjector.prepareSubmit).not.toHaveBeenCalled();
    expect(memoryInjector.buildInjectionMessage).toHaveBeenCalledTimes(2);
    expect(addSystemNoticeOnce).toHaveBeenCalledTimes(2);
  });

  it("writes the whole index once-only and a delta as a state change, both ahead of the snapshot", async () => {
    const calls: Array<[string, { latestOnly?: boolean } | undefined]> = [];
    const addSystemNoticeOnce = (content: string, options?: { latestOnly?: boolean }): boolean => {
      calls.push([content, options]);
      return true;
    };
    const whole = mockInjector({ indexNotice: vi.fn(() => ({ text: "[INDEX]", delta: false })) });
    const delta = mockInjector({ indexNotice: vi.fn(() => ({ text: "[DELTA]", delta: true })) });

    commitPreparedMemoryInjectionToHistory({
      memoryInjector: whole,
      addSystemNoticeOnce,
      hasSystemNotice
    });
    commitPreparedMemoryInjectionToHistory({
      memoryInjector: delta,
      addSystemNoticeOnce,
      hasSystemNotice
    });

    expect(calls).toEqual([
      ["[INDEX]", undefined],
      ["[MEMORY] user prefers tabs", undefined],
      ["[DELTA]", { latestOnly: true }],
      ["[MEMORY] user prefers tabs", undefined]
    ]);
  });

  it("writes an index delta even when the request shows no memory", async () => {
    const addSystemNoticeOnce = vi.fn(() => true);
    const memoryInjector = mockInjector({
      buildInjectionMessage: vi.fn(() => ({
        success: true,
        memoryCount: 0,
        tokenEstimate: 0,
        categoriesIncluded: []
      })),
      indexNotice: vi.fn(() => ({ text: "[DELTA]", delta: true }))
    });

    expect(
      commitPreparedMemoryInjectionToHistory({
        memoryInjector,
        addSystemNoticeOnce,
        hasSystemNotice
      })
    ).toBe(true);
    expect(addSystemNoticeOnce).toHaveBeenCalledWith("[DELTA]", { latestOnly: true });
  });
});
