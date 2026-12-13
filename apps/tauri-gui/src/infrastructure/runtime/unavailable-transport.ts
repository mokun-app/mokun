/**
 * Honest no-op transport for browser dev/tests: every call reports that the
 * native runtime bridge is unavailable instead of faking a backend. Extracted
 * from `App.tsx` to keep the container thin.
 */

import type { TransportAdapter } from "./runtime-client.js";

export function unavailableTransport(): TransportAdapter {
  return {
    connect: async () => {
      throw new Error("Native runtime bridge is not available in this build");
    },
    execute: async () => ({
      ok: false,
      body: null,
      transportError: "Native runtime bridge is not available"
    }),
    disconnect: async () => {}
  };
}
