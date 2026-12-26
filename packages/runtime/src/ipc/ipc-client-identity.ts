/** Who a presented IPC token belongs to. */

import { createHash, timingSafeEqual } from "node:crypto";
import type { CompanionAccess, IpcClientIdentity } from "./companion-access.js";
import { isLoopbackPeer } from "./ipc-auth-throttle.js";

/** Constant-time token check. Both sides are hashed first so neither length
 *  nor prefix of the secret leaks through comparison timing. */
function tokenMatches(candidate: unknown, authToken: string): boolean {
  if (typeof candidate !== "string") return false;
  const a = createHash("sha256").update(candidate).digest();
  const b = createHash("sha256").update(authToken).digest();
  return timingSafeEqual(a, b);
}

/** Who a presented token belongs to; null when it opens nothing. */
export function identifyIpcClient(
  candidate: unknown,
  remote: string,
  authToken: string,
  companionAccess: CompanionAccess | undefined
): IpcClientIdentity | null {
  if (typeof candidate !== "string") return null;
  if (!companionAccess) return tokenMatches(candidate, authToken) ? { kind: "shared" } : null;
  const device = companionAccess.authenticate(candidate);
  if (device) return { kind: "device", ...device };
  return tokenMatches(candidate, authToken) && isLoopbackPeer(remote) ? { kind: "admin" } : null;
}
