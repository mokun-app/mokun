import { readFileSync, utimesSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { createNamedLease } from "./named-lease.js";

const STALE_MS = 45_000;

async function leaseFile(): Promise<string> {
  return path.join(await makeTempDir("mokun-named-lease-"), "agent-runs", "job.lock");
}

function opts(pid: number, now: () => number, alive: (pid: number) => boolean = () => true) {
  return {
    staleMs: STALE_MS,
    pid,
    now,
    isAlive: alive,
    readStart: (target: number) => `start-${target}`
  };
}

describe("named lease", () => {
  it("is held by one owner, refreshed by its heartbeat and released", async () => {
    const file = await leaseFile();
    let t = 1_000_000;
    const a = createNamedLease(
      file,
      opts(11, () => t)
    );
    const b = createNamedLease(
      file,
      opts(22, () => t)
    );
    expect(a.tryAcquire()).toBe(true);
    expect(b.tryAcquire()).toBe(false);
    t += 20_000;
    expect(a.tryAcquire()).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ pid: 11, heartbeatAt: t });
    a.release();
    expect(b.tryAcquire()).toBe(true);
  });

  it("takes over from a dead owner and from a silent heartbeat, never from a live one", async () => {
    const file = await leaseFile();
    const t = 5_000_000;
    const dead = createNamedLease(
      file,
      opts(11, () => t)
    );
    expect(dead.tryAcquire()).toBe(true);
    const heir = createNamedLease(
      file,
      opts(
        22,
        () => t,
        (pid) => pid !== 11
      )
    );
    expect(heir.tryAcquire()).toBe(true);
    const bystander = createNamedLease(
      file,
      opts(33, () => t)
    );
    expect(bystander.tryAcquire()).toBe(false);
    // The owner lives but stopped beating: a contender much later ends the lease.
    const later = createNamedLease(
      file,
      opts(44, () => t + STALE_MS + 1)
    );
    expect(later.tryAcquire()).toBe(true);
  });

  it("backs off when the lease it judged stale was renewed before the rename", async () => {
    const file = await leaseFile();
    const t = 9_000_000;
    const owner = createNamedLease(
      file,
      opts(11, () => t)
    );
    expect(owner.tryAcquire()).toBe(true);
    // The contender reads the lease as it was, then the owner beats before the contender's rename:
    // same pid and heartbeat text, but a newer mtime tells the file is not the one judged.
    let reads = 0;
    const contender = createNamedLease(file, {
      ...opts(22, () => t + STALE_MS + 1),
      isAlive: () => {
        if (reads++ === 0) {
          const future = new Date(Date.now() + 60_000);
          utimesSync(file, future, future);
        }
        return true;
      }
    });
    expect(contender.tryAcquire()).toBe(false);
    expect(JSON.parse(readFileSync(file, "utf8")).pid).toBe(11);
  });
});
