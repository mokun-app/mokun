/**
 * Resident-memory ceiling for a sandboxed process tree.
 *
 * The OS sandboxes bound files and network, not memory: a model-written
 * program that builds a 20 GB frame swaps the whole machine before any
 * timeout fires. RLIMIT_AS is not enforced on macOS and does not cover a
 * wrapper's grandchildren (Seatbelt shell → python), so the host samples the
 * tree's summed RSS and kills it past the ceiling. One `ps` per interval for
 * the whole process table. Windows (no `ps`) has no memory ceiling yet —
 * only the timeout bounds a run there.
 */

import { execFile } from "node:child_process";

export interface ProcessTreeSample {
  pid: number;
  ppid: number;
  rssKb: number;
}

/** Parse `ps -A -o pid=,ppid=,rss=` output. */
export function parsePsTable(output: string): ProcessTreeSample[] {
  const rows: ProcessTreeSample[] = [];
  for (const line of output.split("\n")) {
    const [pid, ppid, rss] = line.trim().split(/\s+/).map(Number);
    if (Number.isFinite(pid) && Number.isFinite(ppid) && Number.isFinite(rss)) {
      rows.push({ pid: pid!, ppid: ppid!, rssKb: rss! });
    }
  }
  return rows;
}

/** Summed RSS (bytes) of `rootPid` and every descendant in the table. */
export function treeRssBytes(rows: readonly ProcessTreeSample[], rootPid: number): number {
  const children = new Map<number, number[]>();
  for (const row of rows) children.set(row.ppid, [...(children.get(row.ppid) ?? []), row.pid]);
  const rss = new Map(rows.map((row) => [row.pid, row.rssKb]));
  let total = 0;
  const stack = [rootPid];
  const seen = new Set<number>();
  while (stack.length > 0) {
    const pid = stack.pop()!;
    if (seen.has(pid)) continue;
    seen.add(pid);
    total += (rss.get(pid) ?? 0) * 1024;
    stack.push(...(children.get(pid) ?? []));
  }
  return total;
}

/**
 * Sample the tree under `rootPid` every `intervalMs`; call `onExceed` once
 * when its RSS passes `limitBytes`. Returns the stop function.
 */
export function watchProcessTreeMemory(
  rootPid: number | undefined,
  limitBytes: number,
  onExceed: (rssBytes: number) => void,
  intervalMs = 1_000
): () => void {
  if (rootPid === undefined || process.platform === "win32") return () => undefined;
  let stopped = false;
  let pending = false;
  const timer = setInterval(() => {
    if (stopped || pending) return;
    pending = true;
    execFile(
      "ps",
      ["-A", "-o", "pid=,ppid=,rss="],
      { maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => {
        pending = false;
        if (stopped || error) return;
        const rss = treeRssBytes(parsePsTable(stdout), rootPid);
        if (rss > limitBytes) {
          stopped = true;
          clearInterval(timer);
          onExceed(rss);
        }
      }
    );
  }, intervalMs);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
