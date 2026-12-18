/** "Use" on a found local server: the one request in flight and whether it failed. */

import { useState } from "react";

export interface AdoptServer {
  busy: boolean;
  failed: boolean;
  use: () => void;
}

export function useAdoptServer(onUse: () => Promise<void>): AdoptServer {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const use = (): void => {
    setBusy(true);
    setFailed(false);
    void onUse()
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  return { busy, failed, use };
}
