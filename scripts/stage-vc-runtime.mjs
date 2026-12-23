/**
 * Put Microsoft's C++ runtime beside every staged Windows binary that needs it.
 *
 * Prebuilt binaries (ONNX Runtime, llama.cpp) import `MSVCP140.dll` and its
 * siblings, which Windows itself does not have: without the Visual C++
 * Redistributable they fail to load. Mokun installs without administrator
 * rights, so it cannot run that installer; the libraries go beside the
 * importing file instead, the app-local deployment Microsoft documents.
 *
 * What to copy is read from the import tables, not from a list of packages, so
 * a new native dependency is covered by itself. The libraries come from the
 * Visual Studio on the build host (`VC/Redist/MSVC`), which every Windows build
 * needs anyway (whisper.cpp, the Rust shell).
 */

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const VC_RUNTIME = /^(msvcp140|vcruntime140|concrt140)[a-z0-9_]*\.dll$/;
/** PE machine type → the folder name Visual Studio uses. */
const ARCHITECTURES = new Map([
  [0x8664, "x64"],
  [0xaa64, "arm64"]
]);

/**
 * Architecture and imported library names (lower case) of a 64-bit PE file;
 * null for anything else.
 * @param {Buffer} file
 */
export function peImports(file) {
  if (file.length < 0x40 || file.toString("latin1", 0, 2) !== "MZ") return null;
  const header = file.readUInt32LE(0x3c);
  if (header + 24 > file.length || file.toString("latin1", header, header + 4) !== "PE\0\0") {
    return null;
  }
  const arch = ARCHITECTURES.get(file.readUInt16LE(header + 4));
  const optional = header + 24;
  if (!arch || file.readUInt16LE(optional) !== 0x20b) return null;
  const sectionCount = file.readUInt16LE(header + 6);
  const firstSection = optional + file.readUInt16LE(header + 20);
  const offsetOf = (address) => {
    for (let index = 0; index < sectionCount; index += 1) {
      const section = firstSection + index * 40;
      const size = Math.max(file.readUInt32LE(section + 8), file.readUInt32LE(section + 16));
      const start = file.readUInt32LE(section + 12);
      if (address >= start && address < start + size) {
        return address - start + file.readUInt32LE(section + 20);
      }
    }
    return null;
  };
  const names = [];
  const table = file.readUInt32LE(optional + 120);
  let entry = table === 0 ? null : offsetOf(table);
  while (entry !== null && file.readUInt32LE(entry + 12) !== 0) {
    const name = offsetOf(file.readUInt32LE(entry + 12));
    if (name === null) break;
    names.push(file.toString("latin1", name, file.indexOf(0, name)).toLowerCase());
    entry += 20;
  }
  return { arch, names };
}

function* nativeFiles(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) yield* nativeFiles(file);
    else if (/\.(exe|dll|node)$/i.test(entry.name)) yield file;
  }
}

/** The newest `VC/Redist/MSVC/<version>` of the build host's Visual Studio. */
export function findVcRedist(env = process.env) {
  const vswhere = path.join(
    env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)",
    "Microsoft Visual Studio",
    "Installer",
    "vswhere.exe"
  );
  if (!existsSync(vswhere)) return null;
  const studio = execFileSync(
    vswhere,
    ["-latest", "-products", "*", "-property", "installationPath"],
    { encoding: "utf8" }
  ).trim();
  const versions = path.join(studio, "VC", "Redist", "MSVC");
  if (!studio || !existsSync(versions)) return null;
  const newest = readdirSync(versions)
    .filter((name) => /^\d+\.\d+\.\d+$/.test(name))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .at(-1);
  return newest ? path.join(versions, newest) : null;
}

/** Library name (lower case) → path, for one architecture of a redist folder. */
function redistLibraries(redist, arch) {
  const folder = path.join(redist, arch);
  const libraries = new Map();
  if (!existsSync(folder)) return libraries;
  for (const entry of readdirSync(folder)) {
    if (!/^Microsoft\.VC\d+\.CRT$/i.test(entry)) continue;
    for (const name of readdirSync(path.join(folder, entry))) {
      libraries.set(name.toLowerCase(), path.join(folder, entry, name));
    }
  }
  return libraries;
}

/**
 * Copy what is missing beside the importing files under `folders`.
 * @returns {{ copied: string[], missing: string[] }} `missing` names each
 *   library that `redist` does not have, with the file that needs it.
 */
export function stageVcRuntime({ folders, redist }) {
  const copied = [];
  const missing = [];
  const libraries = new Map();
  const queue = folders.filter((folder) => existsSync(folder)).flatMap((f) => [...nativeFiles(f)]);
  for (let file = queue.shift(); file; file = queue.shift()) {
    const imports = peImports(readFileSync(file));
    for (const name of imports?.names.filter((entry) => VC_RUNTIME.test(entry)) ?? []) {
      const beside = path.join(path.dirname(file), name);
      if (existsSync(beside)) continue;
      if (!libraries.has(imports.arch)) {
        libraries.set(imports.arch, redist ? redistLibraries(redist, imports.arch) : new Map());
      }
      const source = libraries.get(imports.arch).get(name);
      if (!source) {
        missing.push(`${name} (${imports.arch}) for ${file}`);
        continue;
      }
      copyFileSync(source, beside);
      copied.push(beside);
      // The runtime's own libraries import each other.
      queue.push(beside);
    }
  }
  return { copied, missing };
}
