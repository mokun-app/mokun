import path from "node:path";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { openHarnessOwnedDir, readHarnessOwnedText } from "../../utils/harness-fs.js";
import type { StackFamily, StackId } from "./stack-bootstrap-types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const MARKER_REL = ".mokun/stack-bootstrap.json";

export interface StackBootstrapMarker {
  version: 1;
  stack: StackId;
  family: StackFamily;
  bootstrappedAt: string;
}

export function bootstrapMarkerPath(workspaceRoot: string): string {
  return path.join(workspaceRoot, MARKER_REL);
}

export function readBootstrapMarker(workspaceRoot: string): Promise<StackBootstrapMarker | null> {
  try {
    const raw = readHarnessOwnedText(workspaceRoot, MARKER_REL);
    if (raw === null) return Promise.resolve(null);
    const parsed = JSON.parse(raw) as StackBootstrapMarker;
    if (parsed?.version === 1 && parsed.stack && parsed.family) return Promise.resolve(parsed);
  } catch (error) {
    noteSuppressedError("stack-marker.readBootstrapMarker", error, "probe");
  }
  return Promise.resolve(null);
}

export async function writeBootstrapMarker(
  workspaceRoot: string,
  marker: Omit<StackBootstrapMarker, "version" | "bootstrappedAt"> & { bootstrappedAt?: string }
): Promise<void> {
  const markerPath = bootstrapMarkerPath(workspaceRoot);
  await openHarnessOwnedDir(workspaceRoot, ".mokun");
  const payload: StackBootstrapMarker = {
    version: 1,
    stack: marker.stack,
    family: marker.family,
    bootstrappedAt: marker.bootstrappedAt ?? new Date().toISOString()
  };
  await writeFileAtomicAsync(markerPath, JSON.stringify(payload, null, 2) + "\n");
}
