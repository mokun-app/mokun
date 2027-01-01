/**
 * The connectors of the open project that wait for a decision: load on connect,
 * ask about all of them in one dialog. Banner first, Review opens the dialog.
 * Matches Swift `McpProjectTrustViewModel`.
 */

import { useCallback, useEffect, useState } from "react";
import type { RuntimePort } from "../application/project-port.js";
import { isRecord } from "../domain/is-record.js";
import {
  readPendingMcpServer,
  type PendingMcpServer
} from "../features/interactions/McpTrustDialog.js";
import { uiText } from "../i18n/ui-text.js";

export interface PendingMcpQueue {
  /** Servers still awaiting a decision. */
  pending: PendingMcpServer[];
  /** The dialog about them is open. */
  presented: boolean;
  busy: boolean;
  error: string | null;
  present: () => void;
  /** Starts these and closes the dialog; the others keep waiting. */
  start: (names: string[]) => Promise<void>;
  /** Blocks these; the dialog stays for the rest. */
  block: (names: string[]) => Promise<void>;
  /** Close the dialog without a decision: every server keeps waiting. */
  dismiss: () => void;
}

export function usePendingMcp(
  chatStore: RuntimePort,
  ready: boolean,
  /** Servers the runtime reports missing: a change means a repo server may now wait for consent. */
  missingServerNames: readonly string[]
): PendingMcpQueue {
  const [pending, setPending] = useState<PendingMcpServer[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    const outcome = await chatStore.executeRaw("getPendingMcpProjectServers", {});
    if (
      outcome.kind !== "ok" ||
      !isRecord(outcome.result) ||
      !Array.isArray(outcome.result.pending)
    ) {
      return;
    }
    const next = outcome.result.pending
      .map((entry) => readPendingMcpServer(entry))
      .filter((entry): entry is PendingMcpServer => entry !== null);
    setPending(next);
  }, [chatStore]);

  const missingKey = missingServerNames.join("\n");
  useEffect(() => {
    if (ready) {
      void load();
    }
  }, [ready, load, missingKey]);

  const decide = useCallback(
    async (
      method: "trustMcpProjectServer" | "blockMcpProjectServer",
      names: string[]
    ): Promise<boolean> => {
      const starts = method === "trustMcpProjectServer";
      setBusy(true);
      setError(null);
      try {
        for (const name of names) {
          // Trust echoes the digest of the launch the dialog showed (runtime re-checks it).
          const launchDigest = pending.find((server) => server.name === name)?.launchDigest;
          const outcome = await chatStore.command(
            method,
            starts ? { name, launchDigest } : { name }
          );
          if (outcome.kind === "refused") {
            setError(
              uiText(starts ? "interactions.errors.trustMcp" : "interactions.errors.blockMcp", {
                name
              })
            );
            return false;
          }
          setPending((prev) => prev.filter((server) => server.name !== name));
        }
        return true;
      } finally {
        await load();
        setBusy(false);
      }
    },
    [chatStore, load, pending]
  );

  return {
    pending,
    presented: open && pending.length > 0,
    busy,
    error,
    present: () => {
      setError(null);
      setOpen(true);
    },
    start: async (names) => {
      if (await decide("trustMcpProjectServer", names)) setOpen(false);
    },
    block: async (names) => {
      await decide("blockMcpProjectServer", names);
    },
    dismiss: () => setOpen(false)
  };
}
