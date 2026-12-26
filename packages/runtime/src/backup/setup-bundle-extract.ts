/**
 * Unpacking a setup bundle archive into a staging folder and validating it.
 */
import path from "node:path";
import {
  type SetupBundleManifest,
  SETUP_BUNDLE_MAX_BYTES,
  SETUP_BUNDLE_MANIFEST,
  parseSetupBundleManifest
} from "./setup-bundle-format.js";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, lstatSync, existsSync, statSync, rmSync } from "node:fs";
import { type ZipLimits, readZipDirectory, extractZip } from "../utils/zip-archive.js";
import {
  MAX_DOCUMENT_ARCHIVE_ENTRIES,
  MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES
} from "../tools/document/source-admission.js";
import { makeHostStagingDirSync } from "../platform/host-staging.js";

export interface ExtractedBundle {
  dir: string;
  digest: string;
  manifest: SetupBundleManifest;
}

function archiveDigest(archivePath: string): string {
  return createHash("sha256").update(readFileSync(archivePath)).digest("hex");
}

/** No links of any kind: an export never writes one. */
function assertNoLinks(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (lstatSync(full).isSymbolicLink()) {
      throw new Error(`Setup bundle contains a link (${entry.name}); refusing to import it.`);
    }
    if (entry.isDirectory()) assertNoLinks(full);
  }
}

/**
 * A bundle is skills, commands and a manifest, so it takes the document-archive
 * bounds (`source-admission.ts`): the expansion bound is four times the packed cap.
 * @provenance derived from SETUP_BUNDLE_MAX_BYTES and the document-archive bounds
 */
const SETUP_BUNDLE_LIMITS: ZipLimits = {
  maxEntries: MAX_DOCUMENT_ARCHIVE_ENTRIES,
  maxExpandedBytes: MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES
};

export async function withExtracted<T>(
  archivePath: string,
  expectedDigest: string | undefined,
  fn: (bundle: ExtractedBundle) => Promise<T> | T
): Promise<T> {
  if (!path.isAbsolute(archivePath) || !existsSync(archivePath)) {
    throw new Error("Setup bundle was not found");
  }
  if (statSync(archivePath).size > SETUP_BUNDLE_MAX_BYTES) {
    throw new Error("Setup bundle is too large");
  }
  const digest = archiveDigest(archivePath);
  if (expectedDigest !== undefined && digest !== expectedDigest) {
    throw new Error("The setup bundle changed since the preview — preview it again.");
  }
  const names = readZipDirectory(archivePath, SETUP_BUNDLE_LIMITS).map((entry) => entry.name);
  if (!names.includes(SETUP_BUNDLE_MANIFEST)) {
    throw new Error("Not a Mokun setup bundle (missing mokun-setup.json).");
  }
  const dir = makeHostStagingDirSync("mokun-setup-import-");
  try {
    extractZip(archivePath, dir, SETUP_BUNDLE_LIMITS);
    assertNoLinks(dir);
    const manifest = parseSetupBundleManifest(
      JSON.parse(readFileSync(path.join(dir, SETUP_BUNDLE_MANIFEST), "utf8")) as unknown
    );
    return await fn({ dir, digest, manifest });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function bundlePath(bundle: ExtractedBundle, rel: string): string {
  return path.join(bundle.dir, ...rel.split("/"));
}
