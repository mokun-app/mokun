import { describe, expect, it } from "vitest";

import { EmbedLaneScheduler, resolveEmbedLane } from "./embed-lane-scheduler.js";

/** A task that records its label on completion and resolves on demand. */
function controlledTask(
  label: string,
  order: string[]
): { task: () => Promise<void>; finish: () => void } {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    task: async () => {
      await gate;
      order.push(label);
    },
    finish: release
  };
}

describe("EmbedLaneScheduler", () => {
  it("lets an interactive task overtake queued bulk tasks", async () => {
    const scheduler = new EmbedLaneScheduler();
    const order: string[] = [];

    const first = controlledTask("bulk-1", order);
    const second = controlledTask("bulk-2", order);
    const query = controlledTask("query", order);

    const running = [
      scheduler.run("bulk", first.task),
      scheduler.run("bulk", second.task),
      scheduler.run("interactive", query.task)
    ];
    // Finish the in-flight bulk batch — the interactive task must go next.
    first.finish();
    query.finish();
    second.finish();
    await Promise.all(running);

    expect(order).toEqual(["bulk-1", "query", "bulk-2"]);
  });

  it("keeps a multi-batch interactive job ahead of bulk work queued behind it", async () => {
    const scheduler = new EmbedLaneScheduler();
    const order: string[] = [];
    const batch = (label: string) => async () => {
      order.push(label);
    };
    const bulkBatch = controlledTask("bulk", order);
    const running = scheduler.run("bulk", bulkBatch.task); // in flight
    const queuedBulk = scheduler.run("bulk", batch("bulk-2"));
    const job = (async () => {
      for (const label of ["job-1", "job-2", "job-3"])
        await scheduler.run("interactive", batch(label));
    })();
    bulkBatch.finish();
    await Promise.all([running, queuedBulk, job]);

    expect(order).toEqual(["bulk", "job-1", "job-2", "job-3", "bulk-2"]);
  });

  it("goes idle after the last batch and takes the next task at once", async () => {
    const scheduler = new EmbedLaneScheduler();
    await scheduler.run("bulk", async () => {});
    await scheduler.run("bulk", async () => {});
    await expect(scheduler.run("interactive", async () => "free")).resolves.toBe("free");
  });

  it("preserves FIFO order within a lane", async () => {
    const scheduler = new EmbedLaneScheduler();
    const order: string[] = [];
    const tasks = ["a", "b", "c"].map((label) => controlledTask(label, order));
    const running = tasks.map((t) => scheduler.run("bulk", t.task));
    for (const t of tasks) t.finish();
    await Promise.all(running);
    expect(order).toEqual(["a", "b", "c"]);
  });

  it("releases the slot when a task throws", async () => {
    const scheduler = new EmbedLaneScheduler();
    await expect(
      scheduler.run("bulk", async () => {
        throw new Error("batch failed");
      })
    ).rejects.toThrow("batch failed");
    // Slot must be free again for the next task.
    await expect(scheduler.run("interactive", async () => "ok")).resolves.toBe("ok");
  });
});

describe("resolveEmbedLane", () => {
  it("follows the kind unless the caller names a lane", () => {
    expect(resolveEmbedLane("query")).toBe("interactive");
    expect(resolveEmbedLane("document")).toBe("bulk");
    expect(resolveEmbedLane("document", "interactive")).toBe("interactive");
    expect(resolveEmbedLane("query", "bulk")).toBe("bulk");
  });
});
