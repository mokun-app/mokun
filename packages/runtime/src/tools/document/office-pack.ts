/**
 * The optional Office rendering pack:
 * an official LibreOffice build, downloaded only when the user opts in (the
 * clients show the size first), verified against the pinned SHA-256 and
 * installed into Mokun's own directory — never system-wide, no admin rights.
 * `office-render.ts` `findLibreOffice` picks it up like any installed copy;
 * with it, foreign .doc/.xls/.ppt convert and Office files render on Linux /
 * Windows too.
 *
 *   macOS   DMG → LibreOffice.app copied out of the mounted image
 *   Linux   official .deb archive → packages unpacked (ar + tar), no dpkg/root
 *   Windows MSI → administrative extract (msiexec /a), no installation
 */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { promisify } from "node:util";

import { mokunConfigDir } from "../../utils/config-dir.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { makeHostStagingDir } from "../../platform/host-staging.js";
import { execFileLearned } from "../../platform/learned-exec.js";
import { failOpenBounds } from "../../utils/deadline.js";
import { opClass } from "../../utils/learned-deadline.js";

const execFileAsync = promisify(execFile);

/**
 * Deadline the unpacking of the Windows installer starts with, until the machine's own durations
 * replace it: `msiexec` copies a payload of about a gigabyte, so the time follows the disk.
 * @provenance prior
 */
const MSI_UNPACK_PRIOR_MS = 30 * 60_000;

export type OfficePackTarget = "darwin-arm64" | "linux-x64" | "win32-x64";

export interface OfficePackArtifact {
  url: string;
  sha256: string;
  bytes: number;
  kind: "dmg" | "deb-tar" | "msi";
  /** Disk space after install (macOS measured 2026-10-01: 804 MiB; others estimated from the same ratio). */
  diskBytes?: number;
}

/** Pinned from download.documentfoundation.org (size + SHA-256 as published in the .mirrorlist). */
export const OFFICE_PACK = {
  version: "26.8.0",
  targets: {
    "darwin-arm64": {
      url: "https://download.documentfoundation.org/libreoffice/stable/26.8.0/mac/aarch64/LibreOffice_26.8.0_MacOS_aarch64.dmg",
      sha256: "8858d8058da4f862f47559486814e65efc27294da67c5e4bb56b006b1ee59f89",
      bytes: 298_773_447,
      kind: "dmg",
      diskBytes: 843_000_000
    },
    "linux-x64": {
      url: "https://download.documentfoundation.org/libreoffice/stable/26.8.0/deb/x86_64/LibreOffice_26.8.0_Linux_x86-64_deb.tar.gz",
      sha256: "d0a6031a3837e48f9854e6d2da6489b9fadbd814afa4741fa32a197741663a22",
      bytes: 219_786_895,
      kind: "deb-tar",
      diskBytes: 620_000_000
    },
    "win32-x64": {
      url: "https://download.documentfoundation.org/libreoffice/stable/26.8.0/win/x86_64/LibreOffice_26.8.0_Win_x86-64.msi",
      sha256: "4aa6c6e1895f4055104effcb556bd3362d20c6ad707c149543304f395ef9db95",
      bytes: 374_906_880,
      kind: "msi",
      diskBytes: 1_060_000_000
    }
  } satisfies Record<OfficePackTarget, OfficePackArtifact>
} as const;

export function officePackTarget(
  platform = process.platform,
  arch = process.arch
): OfficePackTarget | null {
  if (platform === "darwin" && arch === "arm64") return "darwin-arm64";
  if (platform === "linux" && arch === "x64") return "linux-x64";
  if (platform === "win32" && arch === "x64") return "win32-x64";
  return null;
}

/** `~/Library/Application Support/mokun/office-pack` (and the platform equivalents). */
export function officePackDir(): string {
  const override = process.env.MOKUN_OFFICE_PACK_DIR?.trim();
  if (override) return override;
  return path.join(mokunConfigDir(), "office-pack");
}

/** Where `soffice` lives inside an installed pack, per target. */
function sofficeIn(root: string, target: OfficePackTarget): string | null {
  if (target === "darwin-arm64")
    return path.join(root, "LibreOffice.app", "Contents", "MacOS", "soffice");
  if (target === "win32-x64") {
    const nested = path.join(root, "LibreOffice", "program", "soffice.exe");
    return existsSync(nested) ? nested : path.join(root, "program", "soffice.exe");
  }
  // .deb payload: opt/libreoffice<major.minor>/program/soffice
  const opt = path.join(root, "opt");
  const dir = existsSync(opt)
    ? readdirSync(opt).find((name) => name.startsWith("libreoffice"))
    : undefined;
  return dir ? path.join(opt, dir, "program", "soffice") : null;
}

/** The installed pack's soffice, or null. */
export function officePackSoffice(): string | null {
  const target = officePackTarget();
  if (!target) return null;
  const soffice = sofficeIn(path.join(officePackDir(), OFFICE_PACK.version), target);
  return soffice && existsSync(soffice) ? soffice : null;
}

export interface OfficePackStatus {
  /** A pack exists for this platform. */
  supported: boolean;
  installed: boolean;
  version: string;
  /** Download size the clients show before the user agrees. */
  downloadBytes: number;
  /** Disk space the installed pack needs (shown with the download size). */
  diskBytes: number;
  path?: string;
}

export function officePackStatus(): OfficePackStatus {
  const target = officePackTarget();
  const soffice = officePackSoffice();
  return {
    supported: Boolean(target),
    installed: Boolean(soffice),
    version: OFFICE_PACK.version,
    downloadBytes: target ? OFFICE_PACK.targets[target].bytes : 0,
    diskBytes: target ? (OFFICE_PACK.targets[target].diskBytes ?? 0) : 0,
    ...(soffice ? { path: soffice } : {})
  };
}

/** Stream a download to `target`, hashing as it goes (file:// URLs copy — fixtures). */
async function download(
  url: string,
  target: string,
  onProgress?: (received: number) => void
): Promise<string> {
  const hash = createHash("sha256");
  if (url.startsWith("file://")) {
    const bytes = await readFile(new URL(url));
    hash.update(bytes);
    await writeFile(target, bytes);
    onProgress?.(bytes.length);
    return hash.digest("hex");
  }
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`download failed: HTTP ${response.status}`);
  let received = 0;
  const measure = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk);
      received += chunk.length;
      onProgress?.(received);
      done(null, chunk);
    }
  });
  await pipeline(
    Readable.fromWeb(response.body as WebReadableStream<Uint8Array>),
    measure,
    createWriteStream(target)
  );
  return hash.digest("hex");
}

/** Unpack an `ar` archive (the .deb container) — a trivial format, no binutils needed. */
async function unpackAr(file: string, dest: string): Promise<string[]> {
  const bytes = await readFile(file);
  if (bytes.toString("latin1", 0, 8) !== "!<arch>\n")
    throw new Error(`${path.basename(file)} is not an ar archive`);
  const names: string[] = [];
  let offset = 8;
  while (offset + 60 <= bytes.length) {
    const name = bytes
      .toString("latin1", offset, offset + 16)
      .trim()
      .replace(/\/$/, "");
    const size = Number.parseInt(bytes.toString("latin1", offset + 48, offset + 58).trim(), 10);
    const body = bytes.subarray(offset + 60, offset + 60 + size);
    if (name && /^[\w.+-]+$/.test(name)) {
      await writeFile(path.join(dest, name), body);
      names.push(name);
    }
    offset += 60 + size + (size % 2);
  }
  return names;
}

async function installPayload(
  archive: string,
  artifact: OfficePackArtifact,
  staging: string
): Promise<void> {
  if (artifact.kind === "dmg") {
    const mount = await makeHostStagingDir("mokun-lo-mount-");
    await execFileAsync("/usr/bin/hdiutil", [
      "attach",
      "-nobrowse",
      "-readonly",
      "-noautoopen",
      "-mountpoint",
      mount,
      archive
    ]);
    try {
      const app = readdirSync(mount).find(
        (name) => name.endsWith(".app") && /libreoffice/i.test(name)
      );
      if (!app) throw new Error("the disk image holds no LibreOffice.app");
      await execFileAsync("/bin/cp", [
        "-R",
        path.join(mount, app),
        path.join(staging, "LibreOffice.app")
      ]);
    } finally {
      await execFileAsync("/usr/bin/hdiutil", ["detach", mount, "-quiet"]).catch(
        (error: unknown) => {
          noteSuppressedError("office-pack.installPayload", error, "probe");
          return undefined;
        }
      );
      await rm(mount, { recursive: true, force: true });
    }
    return;
  }
  if (artifact.kind === "msi") {
    await execFileLearned(
      "msiexec",
      ["/a", archive, "/qn", `TARGETDIR=${staging}`],
      {},
      { key: opClass("office-pack", "msiexec"), ...failOpenBounds(MSI_UNPACK_PRIOR_MS) }
    );
    return;
  }
  // deb-tar: the tarball holds DEBS/*.deb; each .deb is an ar archive with data.tar.*.
  const extract = await makeHostStagingDir("mokun-lo-deb-");
  try {
    await execFileAsync("tar", ["-xzf", archive, "-C", extract]);
    const debDir = readdirSync(extract)
      .map((d) => path.join(extract, d, "DEBS"))
      .find((d) => existsSync(d));
    if (!debDir) throw new Error("the archive holds no DEBS folder");
    for (const deb of readdirSync(debDir).filter((name) => name.endsWith(".deb"))) {
      const parts = path.join(extract, `${deb}.parts`);
      await mkdir(parts);
      const members = await unpackAr(path.join(debDir, deb), parts);
      const data = members.find((name) => name.startsWith("data.tar"));
      if (data) await execFileAsync("tar", ["-xf", path.join(parts, data), "-C", staging]);
    }
  } finally {
    await rm(extract, { recursive: true, force: true });
  }
}

export interface OfficePackInstallOptions {
  onProgress?: (received: number, total: number) => void;
  /** Tests: a different artifact (e.g. a file:// fixture image). */
  artifact?: OfficePackArtifact;
}

/** Download, verify and install the pack. Idempotent; a failed install leaves nothing behind. */
export async function installOfficePack(
  options: OfficePackInstallOptions = {}
): Promise<{ soffice: string }> {
  const target = officePackTarget();
  if (!target) throw new Error(`no Office rendering pack for ${process.platform}-${process.arch}`);
  const existing = officePackSoffice();
  if (existing && !options.artifact) return { soffice: existing };
  const artifact = options.artifact ?? OFFICE_PACK.targets[target];
  const root = officePackDir();
  await mkdir(root, { recursive: true });
  const work = await mkdtemp(path.join(root, ".install-"));
  try {
    const archive = path.join(work, path.basename(new URL(artifact.url).pathname));
    const digest = await download(artifact.url, archive, (received) =>
      options.onProgress?.(received, artifact.bytes)
    );
    if (digest !== artifact.sha256)
      throw new Error(
        `download did not match the pinned SHA-256 (${digest.slice(0, 12)}…) — not installed`
      );
    const staging = path.join(work, "pack");
    await mkdir(staging);
    await installPayload(archive, artifact, staging);
    const soffice = sofficeIn(staging, target);
    if (!soffice || !existsSync(soffice)) throw new Error("the installed pack has no soffice");
    const final = path.join(root, OFFICE_PACK.version);
    await rm(final, { recursive: true, force: true });
    await rename(staging, final);
    return { soffice: sofficeIn(final, target)! };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** Remove every installed pack version. */
export async function removeOfficePack(): Promise<void> {
  await rm(officePackDir(), { recursive: true, force: true });
}
