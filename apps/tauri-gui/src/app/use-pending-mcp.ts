/**
 * Project MCP trust queue: load on connect, review one server at a time.
 * Matches Swift `McpProjectTrustViewModel`: banner first (`autoPresent: false`),
 * explicit Review asks about one server after the other; Not now leaves one
 * for later and asks about the next, closing the dialog ends the round.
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
  /** Servers still awaiting a trust/block verdict. */
  pending: PendingMcpServer[];
  /** Explicitly presented server (Swift `presentedServer`) — drives the dialog. */
  presented: PendingMcpServer | null;
  busy: boolean;
  error: string | null;
  /** Ask about every pending server, one after the other. */
  present: () => void;
  trust: (name: string) => Promise<void>;
  block: (name: string) => Promise<void>;
  /** Close the dialog without a verdict (keeps the server in the banner queue). */
  dismissPresentation: () => void;
  /** Leave the presented server for later and ask about the next one (Swift Not now). */
  dismiss: () => void;
}

function nextAsked(
  pending: readonly PendingMcpServer[],
  deferred: ReadonlySet<string> | null
): PendingMcpServer | null {
  return (deferred && pending.find((server) => !deferred.has(server.name))) ?? null;
}

export function usePendingMcp(
  chatStore: RuntimePort,
  ready: boolean,
  /** Servers the runtime reports missing: a change means a repo server may now wait for consent. */
  missingServerNames: readonly string[]
): PendingMcpQueue {
  const [pending, setPending] = useState<PendingMcpServer[]>([]);
  /** Servers answered "Not now" in this round; null while no round runs. */
  const [deferred, setDeferred] = useState<ReadonlySet<string> | null>(null);
  const presented = nextAsked(pending, deferred);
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
    setError(null);
  }, [chatStore]);

  const missingKey = missingServerNames.join("\n");
  useEffect(() => {
    if (ready) {
      void load();
    }
  }, [ready, load, missingKey]);

  const mutate = useCallback(
    async (
      method: "trustMcpProjectServer" | "blockMcpProjectServer",
      name: string
    ): Promise<void> => {
      setBusy(true);
      setError(null);
      try {
        // Trust echoes the digest of the launch the dialog showed (runtime re-checks it).
        const launchDigest = pending.find((server) => server.name === name)?.launchDigest;
        const outcome = await chatStore.command(
          method,
          method === "trustMcpProjectServer" ? { name, launchDigest } : { name }
        );
        if (outcome.kind === "refused") {
          setError(
            method === "trustMcpProjectServer"
              ? uiText("interactions.errors.trustMcp", { name })
              : uiText("interactions.errors.blockMcp", { name })
          );
          return;
        }
        setPending((prev) => prev.filter((server) => server.name !== name));
        await load();
      } finally {
        setBusy(false);
      }
    },
    [chatStore, load, pending]
  );

  const present = useCallback((): void => {
    setError(null);
    setDeferred(new Set());
  }, []);

  return {
    pending,
    presented,
    busy,
    error,
    present,
    trust: (name) => mutate("trustMcpProjectServer", name),
    block: (name) => mutate("blockMcpProjectServer", name),
    dismissPresentation: () => setDeferred(null),
    dismiss: () => {
      setError(null);
      if (presented) setDeferred((current) => new Set(current).add(presented.name));
    }
  };
}
