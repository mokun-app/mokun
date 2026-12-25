import { mkdirSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";

import { appendOsSandboxHint } from "../tools/definitions/handlers/shell/shell-result-interpretation.js";
import { canonicalizeSandboxPath } from "../workspace/sandbox-canonical-path.js";
import { buildSeatbeltProfile } from "./profile-generator.js";
import { parseBoundSocketPaths, socketPinPaths } from "./socket-protection.js";

const base = { workspaceRoot: "/Users/demo/project", fullNetwork: false };

describe("socket pins in the Seatbelt profile", () => {
  it("denies removing each pinned path, escaped, and nothing else", () => {
    const profile = buildSeatbeltProfile({
      ...base,
      pinnedSocketPaths: ["/private/tmp/mux-501", '/private/tmp/od"d\\name']
    });
    expect(profile).toContain('(deny file-write-unlink (literal "/private/tmp/mux-501"))');
    expect(profile).toContain('(deny file-write-unlink (literal "/private/tmp/od\\"d\\\\name"))');
    expect(profile).not.toContain("vnode-type SOCKET");
  });

  it.skipIf(process.platform === "win32")(
    "counts the cap over movable sockets only, in path order",
    () => {
      const elsewhere = Array.from({ length: 1999 }, (_, i) => `/srv/demo/${i}/s`);
      const movable = "/private/tmp/demo-mux/default";
      const pin = (bound: readonly string[], sockets: number) =>
        socketPinPaths(bound, ["/private/tmp"], [], { sockets, pathBytes: 4096 }, () => true);
      expect(pin([...elsewhere, movable], 1)).toContain(movable);
      expect(pin(["/private/tmp/z/s", "/private/tmp/a/s"], 1)).toEqual(
        pin(["/private/tmp/a/s", "/private/tmp/z/s"], 1)
      );
      expect(pin(["/private/tmp/z/s", "/private/tmp/a/s"], 1)).toContain("/private/tmp/a/s");
    }
  );

  it("reads bound paths from a netstat listing and skips connected ends", () => {
    const listing = [
      "Active LOCAL (UNIX) domain sockets",
      "Address          Type   Recv-Q Send-Q            Inode             Conn             Refs          Nextref Addr",
      "16799390f99cc900 stream      0      0                0 b4fd4295817f968c                0                0",
      "ad1e47e406e7c09c stream      0      0  70950909b9a74c8                0                0                0 /tmp/mux-501/default",
      "f94724ff21eca22b dgram       0      0 e539eb03548fc377                0                0                0 /tmp/with space/a b",
      "f94724ff21eca22c stream      0      0 e539eb03548fc378                0                0                0 relative.sock"
    ].join("\n");
    expect(parseBoundSocketPaths(listing)).toEqual(["/tmp/mux-501/default", "/tmp/with space/a b"]);
  });
});

describe.skipIf(process.platform === "win32")("paths pinned for bound sockets", () => {
  const servers: net.Server[] = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((s) => new Promise((done) => s.close(done))));
  });

  // Short names: a socket path holds about 100 bytes.
  const root = () => canonicalizeSandboxPath(makeTempDirSync("sk-"));
  async function socketAt(...parts: string[]): Promise<string> {
    const file = path.join(...parts);
    mkdirSync(path.dirname(file), { recursive: true });
    const server = net.createServer();
    servers.push(server);
    await new Promise<void>((done) => server.listen(file, done));
    return file;
  }

  it("pins the socket and every folder above it", async () => {
    const temp = root();
    const socket = await socketAt(temp, "a", "s");
    const pinned = socketPinPaths([socket], [temp], []);
    expect(pinned).toEqual(expect.arrayContaining([socket, path.dirname(socket), temp]));
  });

  it("leaves exempt folders, paths outside the writable roots and non-sockets alone", async () => {
    const temp = root();
    const own = await socketAt(temp, "ws", "s");
    const outside = await socketAt(root(), "s");
    const plain = path.join(temp, "file");
    writeFileSync(plain, "");
    const gone = path.join(temp, "gone");
    expect(socketPinPaths([own, outside, plain, gone], [temp], [path.join(temp, "ws")])).toEqual(
      []
    );
  });

  it("stops at the socket and path caps", async () => {
    const temp = root();
    const sockets = [await socketAt(temp, "a", "s"), await socketAt(temp, "b", "s")];
    const one = socketPinPaths(sockets, [temp], [], { sockets: 1, pathBytes: 4096 });
    const [first, second] = [...sockets].sort();
    expect(one).toContain(first);
    expect(one).not.toContain(second);
    expect(socketPinPaths(sockets, [temp], [], { sockets: 8, pathBytes: 8 })).toEqual([]);
  });
});

describe.skipIf(process.platform === "win32")("the hint for a denial a socket pin caused", () => {
  const socket = "/Users/demo/project/tmp/sockets/web.sock";
  const pinned = [
    socket,
    path.dirname(socket),
    "/Users/demo/project/tmp",
    "/Users/demo/project",
    "/Users/demo",
    "/Users"
  ];
  const containment = { helper: "sandbox-exec", offline: true, pinnedSocketPaths: pinned } as const;
  const hintFor = (output: string) =>
    appendOsSandboxHint(output, output, {
      containment,
      failed: true,
      cwd: "/Users/demo/project"
    });

  it.each([
    "rm: tmp/sockets/web.sock: Operation not permitted\nrm: tmp: Directory not empty",
    "mv: rename tmp to old: Operation not permitted",
    "Error: EPERM: operation not permitted, unlink '/Users/demo/project/tmp/sockets'"
  ])("names the held socket beside the escalate sentence for %s", (output) => {
    const hint = hintFor(output);
    expect(hint).toContain(`A running program holds a socket at \`${socket}\``);
    expect(hint).toContain("until that program has stopped");
    expect(hint).not.toContain("possible cause");
    expect(hint).toContain("escalate=true");
  });

  it("offers the socket only as a possible cause when a line names just the path", () => {
    const hint = hintFor("find: tmp: Operation not permitted");
    expect(hint).toContain("a possible cause is that a running program holds a socket");
    expect(hint).toContain("escalate=true");
  });

  it("does not blame a socket for a read the error names", () => {
    const hint = hintFor(
      "Error: EPERM: operation not permitted, scandir '/Users/demo/project/tmp/sockets'"
    );
    expect(hint).toContain("escalate=true");
    expect(hint).not.toContain("socket at");
  });

  it("says nothing about sockets for a denied path that is not pinned", () => {
    const hint = hintFor("touch: tmp/sockets/note: Operation not permitted");
    expect(hint).toContain("OS sandbox denied");
    expect(hint).not.toContain("socket at");
  });
});
