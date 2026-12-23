import { createHash } from "node:crypto";
import { existsSync, readdirSync, statSync, utimesSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  prunePinnedInstalls,
  systemTarCommand,
  type InstallFetch
} from "../../../platform/pinned-archive-install.js";
import {
  type DonsetchInstallDeps,
  type DonsetchPin,
  donsetchBinaryName,
  ensureDonsetchInstalled,
  installDonsetch,
  installedDonsetchBinary,
  donsetchToolsDir,
  readDonsetchPin,
  resetDonsetchInstallState
} from "./web-donsetch-install.js";

const TARGET = "darwin-arm64";
const BINARY = Buffer.from("#!/bin/sh\necho fake donsetch\n");

function tarEntry(name: string, body: Buffer): Buffer {
  const header = Buffer.alloc(512);
  header.write(name, 0, "utf8");
  header.write("0000755\0", 100);
  header.write(`${body.length.toString(8).padStart(11, "0")}\0`, 124);
  header[156] = "0".charCodeAt(0);
  header.fill(0x20, 148, 156);
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  const padded = Buffer.alloc(Math.ceil(body.length / 512) * 512);
  body.copy(padded);
  return Buffer.concat([header, padded]);
}

function tarFile(...entries: [name: string, body: Buffer][]): Buffer {
  return Buffer.concat([
    ...entries.map(([name, body]) => tarEntry(name, body)),
    Buffer.alloc(1024)
  ]);
}

const TARBALL = gzipSync(tarFile(["donsetch", BINARY]));
const sha = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

function pinFor(tag = "v1.0.0", bytes = TARBALL): DonsetchPin {
  return {
    repo: "example-org/donsetch",
    tag,
    asset: "donsetch-darwin-arm64.tar.gz",
    sha256: sha(bytes)
  };
}

async function pinFile(dir: string, pin: DonsetchPin, targets = [TARGET]): Promise<string> {
  const file = path.join(dir, "donsetch-pin.json");
  await writeFile(
    file,
    JSON.stringify({
      repo: pin.repo,
      tag: pin.tag,
      targets: Object.fromEntries(targets.map((t) => [t, { asset: pin.asset, sha256: pin.sha256 }]))
    })
  );
  return file;
}

/** A fresh Response per call: bodies are single-use. */
function serve(bytes: Buffer, urls: string[] = []): InstallFetch {
  return async (input) => {
    urls.push(String(input));
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: { "content-length": String(bytes.length) }
    });
  };
}

let root: string;
let env: NodeJS.ProcessEnv;
let clock: number;

/** The fake binaries are shell scripts: the start check is stubbed, so the suite runs on Windows too. */
const runs = async (): Promise<undefined> => undefined;

function deps(
  fetchImpl: InstallFetch,
  target = TARGET,
  probe: DonsetchInstallDeps["probe"] = runs
): DonsetchInstallDeps {
  return { fetch: fetchImpl, now: () => clock, env, target, probe };
}

beforeEach(async () => {
  resetDonsetchInstallState();
  root = await makeTempDir("mokun-donsetch-install-");
  clock = 1_000_000;
  env = { MOKUN_DONSETCH_TOOLS_DIR: path.join(root, "tools") };
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const toolsEntries = (): string[] => readdirSync(path.join(root, "tools")).sort();

describe("installDonsetch", () => {
  it("downloads the pinned release URL, verifies it and installs an executable binary", async () => {
    const urls: string[] = [];
    const binary = await installDonsetch(pinFor(), deps(serve(TARBALL, urls)));
    expect(urls).toEqual([
      "https://github.com/example-org/donsetch/releases/download/v1.0.0/donsetch-darwin-arm64.tar.gz"
    ]);
    expect(binary).toBe(path.join(root, "tools", "v1.0.0", "donsetch"));
    expect((statSync(binary).mode & 0o777).toString(8)).toBe("755");
    expect(existsSync(binary)).toBe(true);
    expect(toolsEntries()).toEqual(["v1.0.0"]);
  });

  it("refuses a wrong hash and leaves nothing behind", async () => {
    const tampered = gzipSync(tarFile(["donsetch", Buffer.from("#!/bin/sh\necho evil\n")]));
    await expect(installDonsetch(pinFor("v1.0.0", TARBALL), deps(serve(tampered)))).rejects.toThrow(
      /sha256/
    );
    expect(toolsEntries()).toEqual([]);
  });

  it("leaves nothing behind when the download is interrupted", async () => {
    const interrupted: InstallFetch = async () => {
      let sent = false;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent) controller.error(new Error("socket hang up"));
          else {
            sent = true;
            controller.enqueue(new Uint8Array(TARBALL.subarray(0, 20)));
          }
        }
      });
      return new Response(body, { status: 200 });
    };
    await expect(installDonsetch(pinFor(), deps(interrupted))).rejects.toThrow(/socket hang up/);
    expect(toolsEntries()).toEqual([]);
  });

  it("treats a short body under a declared length as an interrupted, retryable download", async () => {
    const short: InstallFetch = async () =>
      new Response(new Uint8Array(TARBALL.subarray(0, 10)), {
        headers: { "content-length": String(TARBALL.length) }
      });
    await expect(installDonsetch(pinFor(), deps(short))).rejects.toThrow(/interrupted/);
    expect(toolsEntries()).toEqual([]);
  });

  it("installs the Windows release whole: the .exe and the DLL it loads from beside it", async () => {
    const release = gzipSync(
      tarFile(["donsetch.exe", Buffer.from("MZ fake exe")], ["pdfium.dll", Buffer.from("MZ dll")])
    );
    const pin = { ...pinFor("v1.0.0", release), asset: "donsetch-win32-x64.tar.gz" };
    const binary = await installDonsetch(pin, deps(serve(release), "win32-arm64"));
    expect(binary).toBe(path.join(root, "tools", "v1.0.0", "donsetch.exe"));
    expect(existsSync(path.join(root, "tools", "v1.0.0", "pdfium.dll"))).toBe(true);
  });

  it("refuses an archive that lacks this platform's binary", async () => {
    await expect(installDonsetch(pinFor(), deps(serve(TARBALL), "win32-x64"))).rejects.toThrow(
      /no binary/
    );
    expect(toolsEntries()).toEqual([]);
  });

  it("lets two runtimes install at once: one valid copy, no temp folders", async () => {
    const [a, b] = await Promise.all([
      installDonsetch(pinFor(), deps(serve(TARBALL))),
      installDonsetch(pinFor(), deps(serve(TARBALL)))
    ]);
    expect(a).toBe(b);
    expect(toolsEntries()).toEqual(["v1.0.0"]);
    expect(statSync(a).size).toBe(BINARY.length);
  });
});

describe("a release that does not start here", () => {
  const crashes = async (): Promise<string> => "0xc000001d";

  it("is not installed, and the reason names the exit status", async () => {
    await expect(installDonsetch(pinFor(), deps(serve(TARBALL), TARGET, crashes))).rejects.toThrow(
      /does not run on this system \(0xc000001d\)/
    );
    expect(toolsEntries()).toEqual([".unrunnable-v1.0.0"]);
  });

  it("is not downloaded again for a week, then tried once more", async () => {
    const file = await pinFile(root, pinFor());
    const pinned = { ...env, MOKUN_DONSETCH_PIN: file };
    const urls: string[] = [];
    const first = await ensureDonsetchInstalled({
      ...deps(serve(TARBALL, urls), TARGET, crashes),
      env: pinned
    });
    expect(first.status).toBe("unavailable");

    resetDonsetchInstallState();
    clock += 24 * 60 * 60_000;
    const nextSession = await ensureDonsetchInstalled({
      ...deps(serve(TARBALL, urls), TARGET, crashes),
      env: pinned
    });
    expect(nextSession).toEqual({ status: "unavailable", reason: "does not run here" });
    expect(urls).toHaveLength(1);

    resetDonsetchInstallState();
    clock += 7 * 24 * 60 * 60_000;
    const afterUpdate = await ensureDonsetchInstalled({
      ...deps(serve(TARBALL, urls)),
      env: pinned
    });
    expect(afterUpdate.status).toBe("installed");
    expect(urls).toHaveLength(2);
  });

  it("keeps its marker only for the current pin", async () => {
    await expect(
      installDonsetch(pinFor("v1.0.0"), deps(serve(TARBALL), TARGET, crashes))
    ).rejects.toThrow(/does not run/);
    await installDonsetch(pinFor("v2.0.0"), deps(serve(TARBALL)));
    await prunePinnedInstalls(donsetchToolsDir(env), "v2.0.0");
    expect(toolsEntries()).toEqual(["v2.0.0"]);
  });
});

describe("prunePinnedInstalls", () => {
  it("removes older pinned versions and abandoned temp folders, keeps the current tag", async () => {
    await installDonsetch(pinFor("v1.0.0"), deps(serve(TARBALL)));
    const tools = path.join(root, "tools");
    await mkdir(path.join(tools, "v0.9.0"));
    await mkdir(path.join(tools, ".staging-1-aaaa"));
    await mkdir(path.join(tools, ".staging-2-bbbb"));
    const old = new Date(Date.now() - 3 * 24 * 60 * 60_000);
    utimesSync(path.join(tools, ".staging-1-aaaa"), old, old);
    await prunePinnedInstalls(donsetchToolsDir(env), "v1.0.0");
    expect(toolsEntries()).toEqual([".staging-2-bbbb", "v1.0.0"]);
  });

  it("downloads a new pin once and removes the old version", async () => {
    await installDonsetch(pinFor("v1.0.0"), deps(serve(TARBALL)));
    const next = gzipSync(tarFile(["donsetch", Buffer.from("#!/bin/sh\necho v2\n")]));
    const file = await pinFile(root, pinFor("v2.0.0", next));
    const result = await ensureDonsetchInstalled({
      ...deps(serve(next)),
      env: { ...env, MOKUN_DONSETCH_PIN: file }
    });
    expect(result).toEqual({
      status: "installed",
      path: path.join(root, "tools", "v2.0.0", "donsetch")
    });
    expect(toolsEntries()).toEqual(["v2.0.0"]);
  });
});

describe("ensureDonsetchInstalled", () => {
  async function withPin(targets = [TARGET], pin = pinFor()): Promise<NodeJS.ProcessEnv> {
    return { ...env, MOKUN_DONSETCH_PIN: await pinFile(root, pin, targets) };
  }

  it("shares one download between simultaneous callers", async () => {
    const urls: string[] = [];
    const pinned = await withPin();
    const fetchImpl = serve(TARBALL, urls);
    const [a, b] = await Promise.all([
      ensureDonsetchInstalled({ ...deps(fetchImpl), env: pinned }),
      ensureDonsetchInstalled({ ...deps(fetchImpl), env: pinned })
    ]);
    expect(urls).toHaveLength(1);
    expect(a.status).toBe("installed");
    expect(b).toEqual(a);
  });

  it("falls back quietly while offline and retries only after the backoff", async () => {
    const pinned = await withPin();
    let calls = 0;
    const offline: InstallFetch = async () => {
      calls += 1;
      throw new TypeError("fetch failed");
    };
    const first = await ensureDonsetchInstalled({ ...deps(offline), env: pinned });
    expect(first).toEqual({ status: "unavailable", reason: "fetch failed" });
    expect(console.warn).toHaveBeenCalledTimes(1);

    clock += 60_000;
    expect((await ensureDonsetchInstalled({ ...deps(offline), env: pinned })).status).toBe(
      "unavailable"
    );
    expect(calls).toBe(1);

    clock += 10 * 60_000;
    await ensureDonsetchInstalled({ ...deps(offline), env: pinned });
    expect(calls).toBe(2);

    clock += 60 * 60_000;
    const recovered = await ensureDonsetchInstalled({ ...deps(serve(TARBALL)), env: pinned });
    expect(recovered.status).toBe("installed");
  });

  it("stays on the fallback for good after a deleted release or a wrong hash", async () => {
    const pinned = await withPin();
    let calls = 0;
    const gone: InstallFetch = async () => {
      calls += 1;
      return new Response("Not Found", { status: 404 });
    };
    await ensureDonsetchInstalled({ ...deps(gone), env: pinned });
    clock += 365 * 24 * 60 * 60_000;
    const again = await ensureDonsetchInstalled({ ...deps(gone), env: pinned });
    expect(again).toEqual({ status: "unavailable", reason: "failed earlier" });
    expect(calls).toBe(1);
    expect(toolsEntries()).toEqual([]);

    resetDonsetchInstallState();
    const wrong = await withPin([TARGET], { ...pinFor(), sha256: "0".repeat(64) });
    const mismatch = await ensureDonsetchInstalled({ ...deps(serve(TARBALL)), env: wrong });
    expect(mismatch.status).toBe("unavailable");
    expect(toolsEntries()).toEqual([]);
  });

  it("does nothing on a platform the pin does not list, with one log line", async () => {
    const pinned = await withPin([TARGET]);
    const never: InstallFetch = async () => {
      throw new Error("must not fetch");
    };
    for (let i = 0; i < 3; i += 1) {
      const result = await ensureDonsetchInstalled({ ...deps(never, "linux-x64"), env: pinned });
      expect(result).toEqual({ status: "unavailable", reason: "unsupported platform" });
    }
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it("does nothing without a pin file", async () => {
    const result = await ensureDonsetchInstalled({ ...deps(serve(TARBALL)), env });
    expect(result).toEqual({ status: "unavailable", reason: "no pin" });
    expect(existsSync(path.join(root, "tools"))).toBe(false);
  });
});

describe("pin and lookup", () => {
  it("rejects a pin whose tag or asset could escape the tools folder or the release URL", async () => {
    const hostile = { ...pinFor(), tag: "../../etc" };
    const file = await pinFile(root, hostile);
    expect(readDonsetchPin({ MOKUN_DONSETCH_PIN: file }, TARGET)).toEqual({ kind: "none" });
  });

  it("finds the installed binary only for the pinned tag", async () => {
    const file = await pinFile(root, pinFor("v1.0.0"));
    const pinned = { ...env, MOKUN_DONSETCH_PIN: file };
    expect(await installedDonsetchBinary(pinned, TARGET)).toBeNull();
    await installDonsetch(pinFor("v1.0.0"), deps(serve(TARBALL)));
    expect(await installedDonsetchBinary(pinned, TARGET)).toBe(
      path.join(root, "tools", "v1.0.0", "donsetch")
    );
    const newer = await pinFile(root, pinFor("v2.0.0"));
    expect(await installedDonsetchBinary({ ...env, MOKUN_DONSETCH_PIN: newer }, TARGET)).toBeNull();
  });

  it("names the binary per platform", () => {
    expect(donsetchBinaryName("win32-x64")).toBe("donsetch.exe");
    expect(donsetchBinaryName("win32-arm64")).toBe("donsetch.exe");
    expect(donsetchBinaryName("linux-arm64")).toBe("donsetch");
    expect(donsetchBinaryName("darwin-arm64")).toBe("donsetch");
  });

  it("unpacks with System32's tar on Windows, the plain tar elsewhere", () => {
    expect(systemTarCommand("linux", {})).toBe("tar");
    // No such System32 on the test host: PATH decides.
    expect(systemTarCommand("win32", { SystemRoot: path.join(root, "no-windows") })).toBe("tar");
  });
});
