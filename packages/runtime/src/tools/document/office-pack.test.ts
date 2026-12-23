import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { buildMinimalPdf } from "./fixtures/minimal-pdf.js";
import { readPdfUnits } from "./formats/pdf.js";
import {
  installOfficePack,
  OFFICE_PACK,
  officePackStatus,
  officePackTarget,
  removeOfficePack
} from "./office-pack.js";
import { findLibreOffice, renderOfficeToPdf } from "./office-render.js";

const previous = process.env.MOKUN_OFFICE_PACK_DIR;
afterEach(() => {
  vi.unstubAllGlobals();
  if (previous === undefined) delete process.env.MOKUN_OFFICE_PACK_DIR;
  else process.env.MOKUN_OFFICE_PACK_DIR = previous;
});

describe("Office rendering pack", () => {
  it("pins an official build with size and SHA-256 for every supported platform", () => {
    for (const artifact of Object.values(OFFICE_PACK.targets)) {
      expect(artifact.url).toMatch(
        /^https:\/\/download\.documentfoundation\.org\/libreoffice\/stable\/26\.8\.0\//
      );
      expect(artifact.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(artifact.bytes).toBeGreaterThan(100_000_000);
    }
    expect(officePackTarget("darwin", "arm64")).toBe("darwin-arm64");
    expect(officePackTarget("darwin", "x64")).toBeNull();
    expect(officePackTarget("linux", "x64")).toBe("linux-x64");
  });

  it.skipIf(!officePackTarget())(
    "reports a failed write of the download instead of hanging on it",
    async () => {
      process.env.MOKUN_OFFICE_PACK_DIR = await makeTempDir("mokun-office-pack-write-");
      vi.stubGlobal("fetch", async () => new Response(new Uint8Array(1024 * 1024)));
      // A URL without a file name makes the download target a directory, so the write fails.
      const artifact = {
        url: "https://example.com/",
        sha256: "0".repeat(64),
        bytes: 1024 * 1024,
        kind: "dmg" as const
      };
      await expect(installOfficePack({ artifact })).rejects.toThrow(/EISDIR/);
    },
    20_000
  );

  it.skipIf(process.platform !== "darwin" || process.arch !== "arm64")(
    "installs from a disk image after checking the digest, is found by the render chain, and removes cleanly",
    async () => {
      const dir = await makeTempDir("mokun-office-pack-");
      process.env.MOKUN_OFFICE_PACK_DIR = path.join(dir, "pack");
      // A stand-in LibreOffice.app whose soffice "converts" by copying a prepared PDF into --outdir.
      const image = path.join(dir, "image");
      const macos = path.join(image, "LibreOffice.app", "Contents", "MacOS");
      mkdirSync(macos, { recursive: true });
      const pdf = path.join(dir, "rendered.pdf");
      writeFileSync(
        pdf,
        buildMinimalPdf([{ texts: [{ x: 72, y: 700, text: "Rendered by the pack" }] }])
      );
      const soffice = path.join(macos, "soffice");
      writeFileSync(
        soffice,
        `#!/bin/sh\nout=""; last=""\nwhile [ $# -gt 0 ]; do\n  if [ "$1" = "--outdir" ]; then out="$2"; shift; fi\n  last="$1"; shift\ndone\nname=$(basename "$last"); cp "${pdf}" "$out/\${name%.*}.pdf"\n`
      );
      chmodSync(soffice, 0o755);
      const dmg = path.join(dir, "LibreOffice_fixture.dmg");
      execFileSync("/usr/bin/hdiutil", [
        "create",
        "-quiet",
        "-srcfolder",
        image,
        "-format",
        "UDZO",
        "-volname",
        "LibreOffice",
        dmg
      ]);
      const bytes = readFileSync(dmg);
      const artifact = {
        url: pathToFileURL(dmg).href,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        bytes: statSync(dmg).size,
        kind: "dmg" as const
      };

      await expect(
        installOfficePack({ artifact: { ...artifact, sha256: "0".repeat(64) } })
      ).rejects.toThrow(/pinned SHA-256/);
      expect(officePackStatus().installed).toBe(false);

      const progress: number[] = [];
      const installed = await installOfficePack({
        artifact,
        onProgress: (received) => progress.push(received)
      });
      expect(installed.soffice).toContain(
        path.join("26.8.0", "LibreOffice.app", "Contents", "MacOS", "soffice")
      );
      expect(progress.at(-1)).toBe(bytes.length);
      expect(officePackStatus()).toMatchObject({
        supported: true,
        installed: true,
        version: "26.8.0"
      });
      if (!process.env.MOKUN_LIBREOFFICE) expect(findLibreOffice()).toBe(installed.soffice);

      const docx = path.join(dir, "Brief.docx");
      writeFileSync(docx, "not really a docx — the stand-in soffice does not read it");
      const rendered = await renderOfficeToPdf(docx, {
        cacheDir: path.join(dir, "cache"),
        engines: ["libreoffice"]
      });
      if (!rendered.ok) throw new Error(rendered.tried.join(", "));
      expect((await readPdfUnits(rendered.pdfPath, { ocr: false })).units[0]!.text).toContain(
        "Rendered by the pack"
      );

      await removeOfficePack();
      expect(officePackStatus().installed).toBe(false);
    },
    120_000
  );
});
