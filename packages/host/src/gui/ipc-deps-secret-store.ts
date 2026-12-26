import { secretStoreStatus, writeLocalKeySecretConsent, type IpcServerDeps } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";

/** The secret-store question the clients put to the user once (`getSecretStoreStatus` / `setLocalKeySecretConsent`). */
export function secretStoreIpcDeps(
  ctx: GuiRuntimeContext
): Required<Pick<IpcServerDeps, "secretStore">> {
  return {
    secretStore: {
      status: () => secretStoreStatus(ctx.configDir),
      setLocalKeyConsent: (localKey) => writeLocalKeySecretConsent(ctx.configDir, localKey)
    }
  };
}
