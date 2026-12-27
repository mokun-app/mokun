import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";

import { makeTempDir } from "@mokun/core/test-support";

import { discoverRuntime, EnsureError, readEnsure } from "./discover.js";
import { createNodeTransport } from "./transport.js";

const ready = {
  port: 4100,
  pid: 7,
  token: "tok",
  buildHash: "b1",
  attached: false,
  instanceId: "i-1",
  lifetime: "clients",
  features: ["views"],
  protocolVersion: 1,
  sandboxFloor: "require"
};
const line = (value: object): string => `${JSON.stringify(value)}\n`;

afterEach(() => vi.unstubAllEnvs());

describe("the ensure line", () => {
  it("gives the endpoint, views and whether the runtime ran before", () => {
    expect(readEnsure({ stdout: line(ready), stderr: "" })).toEqual({
      port: 4100,
      token: "tok",
      views: true,
      attached: false,
      note: null
    });
  });

  it("keeps a build mismatch as a note beside a usable runtime", () => {
    const stderr =
      "(node) ExperimentalWarning\nmokun runtime ensure: attached to a runtime of another build (b1)\n";
    expect(readEnsure({ stdout: line({ ...ready, attached: true }), stderr })).toMatchObject({
      attached: true,
      note: "attached to a runtime of another build (b1)"
    });
  });

  it("carries the runtime's word about the model key", () => {
    const run = { stdout: line({ ...ready, modelCredential: "expired" }), stderr: "" };
    expect(readEnsure(run).modelCredential).toBe("expired");
  });

  it.each(["protocol_mismatch", "start_failed", "timeout"])("throws the message of %s", (code) => {
    const run = { stdout: line({ error: { code, message: `no runtime: ${code}` } }), stderr: "" };
    expect(() => readEnsure(run)).toThrow(new EnsureError(code, `no runtime: ${code}`));
  });

  it("says what stderr said when there is no line", () => {
    const stderr = "mokun runtime ensure: ENOENT: no such folder\n";
    expect(() => readEnsure({ stdout: "", stderr })).toThrow("ENOENT: no such folder");
  });
});

/** A host binary that starts a detached "runtime" and prints `ensure`'s line for `port`. */
function fakeHost(dir: string, port: number): { bin: string; pidFile: string } {
  const bin = path.join(dir, "bin.mjs");
  const pidFile = path.join(dir, "runtime.pid");
  writeFileSync(
    bin,
    `import { spawn } from "node:child_process";
     import { writeFileSync } from "node:fs";
     const runtime = spawn(process.execPath, ["-e", "setTimeout(() => {}, 20000)"],
       { detached: true, stdio: "ignore" });
     runtime.unref();
     writeFileSync(${JSON.stringify(pidFile)}, String(runtime.pid));
     process.stdout.write(${JSON.stringify(line({ ...ready, port }))});`
  );
  return { bin, pidFile };
}

describe("leaving a shared runtime", () => {
  it("closes the socket and leaves the process running", async () => {
    const server = createServer((_request, response) => response.end("{}"));
    const sockets = new WebSocketServer({ server });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const host = fakeHost(await makeTempDir("tui-ensure-"), (server.address() as AddressInfo).port);
    vi.stubEnv("MOKUN_TUI_HOST_BIN", host.bin);

    const runtime = await discoverRuntime(path.dirname(host.bin));
    const transport = createNodeTransport(runtime, "en");
    const accepted = once(sockets, "connection");
    const { connectionId } = await transport.connect("/w", "code", () => {});
    const [socket] = await accepted;
    const closed = once(socket as NodeJS.EventEmitter, "close");
    await transport.disconnect(connectionId);
    await closed;

    const pid = Number(readFileSync(host.pidFile, "utf8"));
    expect(process.kill(pid, 0)).toBe(true);
    process.kill(pid);
    server.close();
  });
});
