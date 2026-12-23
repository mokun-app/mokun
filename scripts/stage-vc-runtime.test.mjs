import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { peImports, stageVcRuntime } from "./stage-vc-runtime.mjs";

const X64 = 0x8664;
const ARM64 = 0xaa64;

/** The smallest 64-bit PE file with an import table for `names`. */
function peFile(machine, names) {
  const file = Buffer.alloc(0x400);
  const header = 0x40;
  const optional = header + 24;
  const section = optional + 0xf0;
  const [address, offset] = [0x1000, 0x200];
  file.write("MZ", 0, "latin1");
  file.writeUInt32LE(header, 0x3c);
  file.write("PE\0\0", header, "latin1");
  file.writeUInt16LE(machine, header + 4);
  file.writeUInt16LE(1, header + 6);
  file.writeUInt16LE(0xf0, header + 20);
  file.writeUInt16LE(0x20b, optional);
  file.writeUInt32LE(names.length > 0 ? address : 0, optional + 120);
  file.writeUInt32LE(0x200, section + 8);
  file.writeUInt32LE(address, section + 12);
  file.writeUInt32LE(0x200, section + 16);
  file.writeUInt32LE(offset, section + 20);
  let text = (names.length + 1) * 20;
  names.forEach((name, index) => {
    file.writeUInt32LE(address + text, offset + index * 20 + 12);
    file.write(`${name}\0`, offset + text, "latin1");
    text += name.length + 1;
  });
  return file;
}

function write(file, content) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

describe("peImports", () => {
  it("reads the architecture and the imported libraries", () => {
    expect(peImports(peFile(ARM64, ["KERNEL32.dll", "MSVCP140.dll"]))).toEqual({
      arch: "arm64",
      names: ["kernel32.dll", "msvcp140.dll"]
    });
    expect(peImports(peFile(X64, []))).toEqual({ arch: "x64", names: [] });
  });

  it("ignores what is not a 64-bit Windows binary", () => {
    expect(peImports(Buffer.from("MZ"))).toBe(null);
    expect(peImports(Buffer.from("#!/bin/sh\n".repeat(20)))).toBe(null);
    expect(peImports(peFile(0x14c, ["MSVCP140.dll"]))).toBe(null);
  });
});

describe("stageVcRuntime", () => {
  function fixture() {
    const root = makeTempDirSync("mokun-vc-runtime-");
    const redist = path.join(root, "redist");
    const crt = path.join(redist, "x64", "Microsoft.VC145.CRT");
    write(path.join(crt, "msvcp140.dll"), peFile(X64, ["VCRUNTIME140.dll"]));
    write(path.join(crt, "vcruntime140.dll"), peFile(X64, ["KERNEL32.dll"]));
    return { root, redist, app: path.join(root, "app") };
  }

  it("places what a binary imports beside it, with what that needs in turn", () => {
    const { redist, app } = fixture();
    write(path.join(app, "engine", "server.exe"), peFile(X64, ["MSVCP140.dll", "WS2_32.dll"]));
    write(path.join(app, "tools", "plain.exe"), peFile(X64, ["KERNEL32.dll"]));
    const { copied, missing } = stageVcRuntime({ folders: [app], redist });
    expect(copied.map((file) => path.relative(app, file))).toEqual([
      path.join("engine", "msvcp140.dll"),
      path.join("engine", "vcruntime140.dll")
    ]);
    expect(missing).toEqual([]);
    expect(existsSync(path.join(app, "tools", "vcruntime140.dll"))).toBe(false);
  });

  it("keeps a copy the package brought itself", () => {
    const { redist, app } = fixture();
    write(path.join(app, "addon.node"), peFile(X64, ["vcruntime140.dll"]));
    const own = peFile(X64, []);
    write(path.join(app, "vcruntime140.dll"), own);
    expect(stageVcRuntime({ folders: [app], redist }).copied).toEqual([]);
    expect(readFileSync(path.join(app, "vcruntime140.dll")).equals(own)).toBe(true);
  });

  it("names what the build host cannot provide", () => {
    const { redist, app } = fixture();
    write(path.join(app, "addon.node"), peFile(ARM64, ["MSVCP140.dll"]));
    expect(stageVcRuntime({ folders: [app], redist }).missing).toEqual([
      `msvcp140.dll (arm64) for ${path.join(app, "addon.node")}`
    ]);
    expect(stageVcRuntime({ folders: [app], redist: null }).missing).toHaveLength(1);
  });
});
