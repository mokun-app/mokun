/**
 * What a local client needs to find a running runtime, and nothing that starts, reaps or
 * rewrites one: the package export `@mokun/runtime/platform/lease`.
 */
export { listLiveRuntimeLeases, type LiveRuntimeLease } from "./lease.js";
export type { RuntimeLifetime } from "./lockfile.js";
export { canonicalizePath, hashWorkspace } from "../utils/canonical-path.js";
