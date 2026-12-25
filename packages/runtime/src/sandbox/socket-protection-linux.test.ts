import { writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildBwrapArgv } from "./linux-bwrap.js";
import { canonicalizeSandboxPath } from "../workspace/sandbox-canonical-path.js";
import {
  buildSocketMaskArgs,
  linuxHeldSocketPaths,
  parseProcNetUnix,
  provenSocketMasks,
  proveSocketMasks,
  untriedSocketMasks
} from "./socket-protection.js";

const listingOf = (...paths: string[]) =>
  [
    "Num       RefCount Protocol Flags    Type St Inode Path",
    ...paths.map((at) => `0000000000000000: 00000002 00000000 00010000 0001 01 21733 ${at}`)
  ].join("\n");

const base = { workspaceRoot: "/home/demo/project", fullNetwork: false };

describe("/proc/net/unix", () => {
  it("yields bound paths, spaces kept, without abstract names or unbound ends", () => {
    const listing = [
      listingOf("/var/tmp/agent.sock", "@/tmp/.X11-unix/X0"),
      "ffff9c4e1a2b3c00: 00000003 00000000 00000000 0001 03   918 /srv/with space/s",
      "0000000000000000: 00000003 00000000 00000000 0001 03 22001"
    ].join("\n");
    expect(parseProcNetUnix(listing)).toEqual(["/var/tmp/agent.sock", "/srv/with space/s"]);
  });
});

describe.skipIf(process.platform === "win32")("socket masks under bubblewrap", () => {
  it("lays the mask after every folder bind of the real argv", async () => {
    const fake = path.join(makeTempDirSync("sk-bwrap-"), "bwrap");
    writeFileSync(fake, "#!/bin/sh\n", { mode: 0o755 });
    vi.stubEnv("MOKUN_BWRAP_PATH", fake);
    const socket = "/srv/demo/agent.sock";
    const { argv } = buildBwrapArgv(
      {
        ...base,
        workspaceRoot: makeTempDirSync("sk-ws-"),
        extraWritablePaths: [makeTempDirSync("sk-extra-")],
        pinnedSocketPaths: [socket]
      },
      ["/bin/true"]
    );
    vi.unstubAllEnvs();
    const mask = argv.indexOf(socket);
    expect(argv.slice(mask - 2, mask)).toEqual(["--ro-bind", "/dev/null"]);
    expect(mask).toBeGreaterThan(argv.lastIndexOf("--bind"));
    expect(mask).toBeGreaterThan(argv.lastIndexOf("--tmpfs"));
    expect(mask).toBeLessThan(argv.indexOf("--"));
  });

  const mounts = [
    "bwrap",
    ...["--ro-bind", "/", "/"],
    ...["--dev", "/dev"],
    ...["--bind", "/home/demo/project/.sockets", "/tmp"],
    ...["--tmpfs", "/run"],
    ...["--tmpfs", "/home/demo/.agent"],
    ...["--bind", "/home/demo/.cache/tool", "/home/demo/.cache/tool"],
    ...["--tmpfs", "/home/demo/.cache"],
    ...["--bind", "/home/demo/.cache/kept", "/home/demo/.cache/kept"]
  ];

  it("covers only what the mounts so far would show", () => {
    const held = [
      "/var/tmp/agent.sock",
      "/tmp/host.sock",
      "/run/user/1000/bus",
      "/home/demo/.agent/s",
      "/home/demo/.cache/tool/s",
      "/home/demo/.cache/kept/s"
    ];
    expect(buildSocketMaskArgs(held, mounts)).toEqual([
      ...["--ro-bind", "/dev/null", "/var/tmp/agent.sock"],
      ...["--ro-bind", "/dev/null", "/home/demo/.cache/kept/s"]
    ]);
    expect(buildSocketMaskArgs(held, mounts, 1)).toHaveLength(3);
  });

  const coveredBy = (probe: readonly string[]) =>
    probe.filter((_, i) => probe[i - 1] === "/dev/null");

  it("uses a cover only once tried, and tries each new path once", async () => {
    const run = vi.fn(async (_probe: readonly string[]) => true as boolean | undefined);
    const [a, b] = ["/var/tmp/once/a", "/var/tmp/once/b"];
    expect(provenSocketMasks([a])).toEqual([]);
    await proveSocketMasks("bwrap", [a], run);
    await Promise.all([
      proveSocketMasks("bwrap", [a, b], run),
      proveSocketMasks("bwrap", [b, a], run)
    ]);
    expect(run.mock.calls.map(([probe]) => coveredBy(probe))).toEqual([[a], [b]]);
    expect(run.mock.calls[0]![0].slice(-4)).toEqual(["--", "/bin/sh", "-c", ":"]);
    expect(provenSocketMasks([a, b])).toEqual([a, b]);
    expect(untriedSocketMasks([a, "/var/tmp/once/c"])).toEqual(["/var/tmp/once/c"]);
  });

  it("leaves out only the refused path of a refused set", async () => {
    const [good, bad] = ["/var/tmp/set/good", "/var/tmp/set/bad"];
    const run = vi.fn(async (probe: readonly string[]) => !coveredBy(probe).includes(bad));
    await proveSocketMasks("bwrap", [good, bad], run);
    await proveSocketMasks("bwrap", [good, bad], run);
    expect(provenSocketMasks([good, bad])).toEqual([good]);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("asks again after a try that did not finish or threw", async () => {
    const socket = "/var/tmp/late/s";
    await proveSocketMasks("bwrap", [socket], async () => undefined);
    await proveSocketMasks("bwrap", [socket], async () => {
      throw new Error("spawn failed");
    });
    expect(untriedSocketMasks([socket])).toEqual([socket]);
    await proveSocketMasks("bwrap", [socket], async () => true);
    expect(provenSocketMasks([socket])).toEqual([socket]);
  });

  it("runs without masks when the listing cannot be read", () => {
    const logged = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const held = linuxHeldSocketPaths(base, () => {
      throw new Error("EACCES");
    });
    expect(held).toEqual([]);
    logged.mockRestore();
    warned.mockRestore();
  });
});

describe.skipIf(process.platform === "win32")("held sockets the Linux shell may not reach", () => {
  const servers: net.Server[] = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((s) => new Promise((done) => s.close(done))));
  });
  // Short names: a socket path holds about 100 bytes.
  const root = () => canonicalizeSandboxPath(makeTempDirSync("sk-"));
  async function socketAt(dir: string): Promise<string> {
    const file = path.join(dir, "s");
    const server = net.createServer();
    servers.push(server);
    await new Promise<void>((done) => server.listen(file, done));
    return file;
  }

  it("leaves out the shell's own sockets, the opt-ins and non-sockets", async () => {
    const [foreign, workspace, own, docker] = [
      await socketAt(root()),
      await socketAt(root()),
      await socketAt(root()),
      await socketAt(root())
    ];
    const plain = path.join(root(), "file");
    writeFileSync(plain, "");
    const nix = "/nix/var/nix/daemon-socket/socket";
    const input = {
      ...base,
      workspaceRoot: path.dirname(workspace),
      unixSocketDir: path.dirname(own),
      dockerSocketPaths: [docker]
    };
    const listing = () => listingOf(foreign, foreign, workspace, own, docker, plain, nix);
    expect(linuxHeldSocketPaths({ ...input, dockerAccess: true }, listing)).toEqual([foreign]);
    expect(linuxHeldSocketPaths(input, listing)).toEqual([foreign, docker].sort());
  });
});
