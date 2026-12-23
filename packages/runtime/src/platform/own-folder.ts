/** Whether a folder in a place every user can write to is really this user's. */

import { lstatSync } from "node:fs";

import { noteSuppressedError } from "../utils/unknown-error.js";

/** False for a link and for a folder another user put there first. Windows states no owner. */
export function isOwnFolder(dir: string, uid = process.getuid?.()): boolean {
  try {
    const stat = lstatSync(dir);
    return stat.isDirectory() && (uid === undefined || stat.uid === uid);
  } catch (error) {
    noteSuppressedError("own-folder.stat", error, "probe");
    return false;
  }
}
