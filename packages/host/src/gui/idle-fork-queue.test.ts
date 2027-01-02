import { describe, expect, it } from "vitest";

import { IdleForkQueue, type QueuedFork } from "./idle-fork-queue.js";

const LOCAL = "http://127.0.0.1:8123/v1";
const HOSTED = "https://api.example.com/v1";

function world(url: string) {
  const busy = new Set<string>();
  const runs: Array<{ id: string; signal: AbortSignal; finish: () => void }> = [];
  let activity = () => {};
  const queue = new IdleForkQueue<QueuedFork>({
    isBusy: (id) => busy.has(id),
    anyGenerating: () => busy.size > 0,
    onActivityChange: (listener) => void (activity = listener),
    run: (job, signal) =>
      new Promise((resolve) => {
        runs.push({ id: job.sessionId, signal, finish: resolve });
        signal.addEventListener("abort", () => resolve());
      })
  });
  return {
    runs,
    add: (sessionId: string) =>
      queue.add({ sessionId, serving: { gateway: { getEndpointUrl: () => url } } }),
    start: (id: string) => {
      busy.add(id);
      queue.runStarted(id);
    },
    end: (id: string) => {
      busy.delete(id);
      activity();
    }
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("IdleForkQueue", () => {
  it("runs the jobs of several chats one after the other, none lost", async () => {
    const { runs, add } = world(LOCAL);
    add("a");
    add("b");
    expect(runs.map((run) => run.id)).toEqual(["a"]);
    expect(runs[0]!.signal.aborted).toBe(false);
    runs[0]!.finish();
    await settle();
    expect(runs.map((run) => run.id)).toEqual(["a", "b"]);
  });

  it("gives a self-hosted server's slot to a run and tries again after it", async () => {
    const { runs, add, start, end } = world(LOCAL);
    add("a");
    start("b");
    await settle();
    expect(runs[0]!.signal.aborted).toBe(true);
    expect(runs).toHaveLength(1);
    end("b");
    expect(runs.map((run) => run.id)).toEqual(["a", "a"]);
  });

  it("goes on beside another chat's run on a hosted API, and stops for its own chat", async () => {
    const { runs, add, start } = world(HOSTED);
    start("b");
    add("a");
    expect(runs.map((run) => run.id)).toEqual(["a"]);
    start("c");
    expect(runs[0]!.signal.aborted).toBe(false);
    start("a");
    expect(runs[0]!.signal.aborted).toBe(true);
    await settle();
    expect(runs).toHaveLength(1);
  });
});
