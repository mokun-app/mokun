/**
 * Lists the Mach-O files under a folder, found by magic bytes, for sign-mac-app.sh:
 * one "<path depth>\t<exec|lib>\t<path>" line each. The app holds tens of thousands
 * of files, so one process reads them all instead of one per file.
 */
import { closeSync, openSync, readSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const THIN = new Set(["feedface", "feedfacf", "cefaedfe", "cffaedfe"]);
const LIBRARY = /\.(dylib|so|node)$/;
/** A Java class file shares 0xcafebabe; its version number is far above any count of architectures. */
const MAX_ARCHITECTURES = 8;

const head = Buffer.alloc(8);

function isMachO(file) {
  const fd = openSync(file, "r");
  let length;
  try {
    length = readSync(fd, head, 0, 8, 0);
  } finally {
    closeSync(fd);
  }
  if (length < 8) return false;
  const magic = head.toString("hex", 0, 4);
  if (THIN.has(magic)) return true;
  if (magic !== "cafebabe" && magic !== "bebafeca") return false;
  const count = magic === "cafebabe" ? head.readUInt32BE(4) : head.readUInt32LE(4);
  return count >= 1 && count <= MAX_ARCHITECTURES;
}

function visit(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) visit(full);
    else if (entry.isFile() && isMachO(full)) {
      const runnable = (statSync(full).mode & 0o111) !== 0 && !LIBRARY.test(entry.name);
      process.stdout.write(`${full.split("/").length}\t${runnable ? "exec" : "lib"}\t${full}\n`);
    }
  }
}

visit(process.argv[2]);
