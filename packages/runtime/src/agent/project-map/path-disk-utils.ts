import { stat } from "node:fs/promises";
import path from "node:path";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export async function pathExistsAsFile(workspaceRoot: string, relPath: string): Promise<boolean> {
  try {
    const fileStat = await stat(path.join(workspaceRoot, relPath));
    return fileStat.isFile();
  } catch (error) {
    noteSuppressedError("path-disk-utils.pathExistsAsFile", error, "probe");
    return false;
  }
}

export async function pathExistsAsDirectory(
  workspaceRoot: string,
  relPath: string
): Promise<boolean> {
  try {
    const fileStat = await stat(path.join(workspaceRoot, relPath));
    return fileStat.isDirectory();
  } catch (error) {
    noteSuppressedError("path-disk-utils.pathExistsAsDirectory", error, "probe");
    return false;
  }
}
