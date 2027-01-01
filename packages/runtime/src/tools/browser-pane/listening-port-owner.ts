/**
 * The TCP ports a process tree listens on. A shell task that merely prints a
 * URL does not own that port; only a listener among the task's own
 * descendants does. Any probe failure answers no listeners (the caller keeps
 * asking).
 */

import { execFileSync } from "node:child_process";

import { parsePsTable } from "../../sandbox/process-tree-memory.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** Upper bound on one probe command; the callers are synchronous permission checks. @provenance cap */
const PROBE_TIMEOUT_MS = 1_500;
/** A full process table or socket listing fits well inside this. @provenance cap */
const PROBE_MAX_BUFFER = 8 * 1024 * 1024;

function run(file: string, args: string[]): string {
  return execFileSync(file, args, {
    encoding: "utf8",
    timeout: PROBE_TIMEOUT_MS,
    maxBuffer: PROBE_MAX_BUFFER,
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true
  });
}

/** `rootPid` plus every descendant in a pid → ppid table. */
export function descendantPids(
  rows: readonly { pid: number; ppid: number }[],
  rootPid: number
): Set<number> {
  const children = new Map<number, number[]>();
  for (const row of rows) children.set(row.ppid, [...(children.get(row.ppid) ?? []), row.pid]);
  const tree = new Set<number>();
  const stack = [rootPid];
  while (stack.length > 0) {
    const pid = stack.pop()!;
    if (tree.has(pid)) continue;
    tree.add(pid);
    stack.push(...(children.get(pid) ?? []));
  }
  return tree;
}

/**
 * The pids of a shell task from `ps -o pid=,ppid=,pgid=` output: the tree under its shell, and what
 * is left of its process group once that shell is gone and its children have another parent.
 */
export function taskPids(listing: string, rootPid: number): Set<number> {
  const rows = listing.split("\n").flatMap((line) => {
    const [pid, ppid, group] = line.trim().split(/\s+/).map(Number);
    return pid && ppid !== undefined && group !== undefined ? [{ pid, ppid, group }] : [];
  });
  const members = rows.filter((row) => row.group === rootPid).map((row) => row.pid);
  return new Set([rootPid, ...members].flatMap((pid) => [...descendantPids(rows, pid)]));
}

/** One listening TCP socket: owning pid, bound address and port. */
export interface PortListener {
  pid: number;
  /** Bound address as the OS prints it (`127.0.0.1`, `*`, `[::1]`, `0.0.0.0`). */
  host: string;
  port: number;
}

function splitAddress(address: string): { host: string; port: number } | null {
  const at = address.lastIndexOf(":");
  const port = Number(address.slice(at + 1));
  return at > 0 && Number.isInteger(port) && port > 0 ? { host: address.slice(0, at), port } : null;
}

/** Listeners from `lsof -Fpn` output (`p<pid>` then `n<address>:<port>` lines). */
export function parseLsofListeners(output: string): PortListener[] {
  const listeners: PortListener[] = [];
  let pid = 0;
  for (const line of output.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    if (!line.startsWith("n") || !Number.isInteger(pid) || pid <= 0) continue;
    const address = splitAddress(line.slice(1));
    if (address) listeners.push({ pid, ...address });
  }
  return listeners;
}

/** LISTENING rows of `netstat -ano` output. */
export function parseNetstatListeners(output: string): PortListener[] {
  const listeners: PortListener[] = [];
  for (const line of output.split("\n")) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5 || !/^TCP/i.test(cols[0]!) || !/^LISTEN/i.test(cols[3]!)) continue;
    const address = splitAddress(cols[1]!);
    const pid = Number(cols[4]);
    if (address && Number.isInteger(pid) && pid > 0) listeners.push({ pid, ...address });
  }
  return listeners;
}

function windowsProcessRows(): { pid: number; ppid: number }[] {
  const out = run("powershell", [
    "-NoProfile",
    "-Command",
    'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) 0" }'
  ]);
  return parsePsTable(out);
}

function probe(rootPid: number): PortListener[] {
  if (process.platform === "win32") {
    const listeners = parseNetstatListeners(run("netstat", ["-ano", "-p", "TCP"]));
    if (listeners.length === 0) return [];
    const tree = descendantPids(windowsProcessRows(), rootPid);
    return listeners.filter((listener) => tree.has(listener.pid));
  }
  let listeners: PortListener[];
  try {
    listeners = parseLsofListeners(run("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"]));
  } catch (error) {
    // lsof exits 1 when nothing listens; a missing binary lands here too.
    noteSuppressedError("listening-port-owner.lsof", error, "probe");
    return [];
  }
  if (listeners.length === 0) return [];
  const tree = taskPids(run("ps", ["-A", "-o", "pid=,ppid=,pgid="]), rootPid);
  return listeners.filter((listener) => tree.has(listener.pid));
}

/** Every TCP port a process in the tree rooted at `rootPid` listens on. */
export function listenersOfTree(rootPid: number): PortListener[] {
  if (!Number.isInteger(rootPid) || rootPid <= 0) return [];
  try {
    return probe(rootPid);
  } catch (error) {
    noteSuppressedError("listening-port-owner.probe", error, "probe");
    return [];
  }
}
