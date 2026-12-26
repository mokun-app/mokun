import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";

import {
  closeEndpointSubmit,
  endpointBusyInOtherProcess,
  openEndpointSubmit,
  setEndpointPresenceRootForTests
} from "./kv-slot-endpoint-presence.js";
import { kvSlotLeaseFor, resetKvSlotLeasesForTests } from "../agent/kv-slot-session-guard.js";

const LOCAL = "http://127.0.0.1:1235/v1";
const HOSTED = "https://api.example.com/v1";

function useTempRoot(): string {
  const root = makeTempDirSync("mokun-endpoint-presence-");
  setEndpointPresenceRootForTests(root);
  return root;
}

/** A marker as another runtime writes it: `<pid>-<session>` in the endpoint's folder. */
function foreignMarker(root: string, pid: number): void {
  openEndpointSubmit(LOCAL, "probe");
  const [dir] = readdirSync(root);
  closeEndpointSubmit(LOCAL, "probe");
  mkdirSync(path.join(root, dir!), { recursive: true });
  writeFileSync(path.join(root, dir!, `${pid}-other-session`), `${pid}\n`);
}

function deadPid(): number {
  const child = spawnSync(process.execPath, ["-e", "process.exit(0)"]);
  return child.pid!;
}

afterEach(() => {
  setEndpointPresenceRootForTests(null);
  resetKvSlotLeasesForTests();
});

describe("endpoint presence across Mokun runtimes", () => {
  it("sees another live process's submit, never its own", () => {
    const root = useTempRoot();
    openEndpointSubmit(LOCAL, "own-session");
    expect(endpointBusyInOtherProcess(LOCAL)).toBe(false);
    foreignMarker(root, process.ppid);
    expect(endpointBusyInOtherProcess(LOCAL)).toBe(true);
  });

  it("removes the marker of a process that no longer exists", () => {
    const root = useTempRoot();
    foreignMarker(root, deadPid());
    expect(endpointBusyInOtherProcess(LOCAL)).toBe(false);
    const [dir] = readdirSync(root);
    expect(readdirSync(path.join(root, dir!))).toEqual([]);
  });

  it("keeps no markers for a hosted endpoint", () => {
    const root = useTempRoot();
    openEndpointSubmit(HOSTED, "own-session");
    expect(readdirSync(root)).toEqual([]);
    expect(endpointBusyInOtherProcess(HOSTED)).toBe(false);
  });

  it("closes the marker when the submit ends", () => {
    const root = useTempRoot();
    openEndpointSubmit(LOCAL, "own-session");
    const [dir] = readdirSync(root);
    expect(readdirSync(path.join(root, dir!))).toHaveLength(1);
    closeEndpointSubmit(LOCAL, "own-session");
    expect(readdirSync(path.join(root, dir!))).toEqual([]);
  });
});

describe("KV slot lease with another runtime on the server", () => {
  it("shares the slot instead of swapping it, and reports the endpoint busy", async () => {
    const root = useTempRoot();
    foreignMarker(root, process.ppid);
    const lease = kvSlotLeaseFor(LOCAL);
    expect(lease.busyOtherThan("chat-a")).toBe(true);
    const ticket = await lease.acquire("chat-a");
    expect(ticket.outcome).toBe("shared");
    ticket.release();
  });

  it("writes its own marker for the length of a submit", async () => {
    const root = useTempRoot();
    const ticket = await kvSlotLeaseFor(LOCAL).acquire("chat-a");
    const [dir] = readdirSync(root);
    expect(readdirSync(path.join(root, dir!))).toEqual([`${process.pid}-chat-a`]);
    ticket.release();
    expect(readdirSync(path.join(root, dir!))).toEqual([]);
  });
});
