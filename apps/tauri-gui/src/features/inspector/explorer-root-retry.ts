import type { MutableRefObject } from "react";
import type { DirListing } from "./explorer-tree.js";

/** @provenance design The root listing can fail only because the runtime is still connecting; it is asked again this often before "could not read" shows. */
const ROOT_RETRY_MS = 1500;
/** @provenance design Re-asks of a root that never listed before the failure is real. */
const ROOT_RETRIES = 3;

/**
 * A root listing that never succeeded stays "loading" and is asked again a few times: the first
 * failure may only be early. Returns whether a retry was scheduled (the caller then keeps "loading").
 */
export function scheduleRootRetry(input: {
  path: string;
  root: DirListing | undefined;
  retries: MutableRefObject<number>;
  generation: MutableRefObject<number>;
  /** The generation the failed load started in; a workspace switch cancels the retry. */
  startedIn: number;
  reload: () => void;
}): boolean {
  const { path, root, retries, generation, startedIn, reload } = input;
  if (path !== "" || root?.status === "ready" || retries.current >= ROOT_RETRIES) return false;
  retries.current += 1;
  window.setTimeout(() => {
    if (startedIn === generation.current) reload();
  }, ROOT_RETRY_MS);
  return true;
}
