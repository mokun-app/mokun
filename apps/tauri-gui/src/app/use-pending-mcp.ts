/**
 * Project MCP trust queue: load on connect, review one server at a time.
 * Matches Swift `McpProjectTrustViewModel`: banner first (`autoPresent: false`),
 * explicit Review presents the dialog; Not now / dismiss snoozes the head.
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
  /** Open the first pending server in the review dialog. */
  present: () => void;
  trust: (name: string) => Promise<void>;
  block: (name: string) => Promise<void>;
  /** Close the dialog without a verdict (keeps the server in the banner queue). */
  dismissPresentation: () => void;
  /** Snooze the head of the queue for this session (Swift Not now). */
  dismiss: () => void;
}

export function usePendingMcp(
  chatStore: RuntimePort,
  ready: boolean,
  /** Servers the runtime reports missing: a change means a repo server may now wait for consent. */
  missingServerNames: readonly string[]
): PendingMcpQueue {
  const [pending, setPending] = useState<PendingMcpServer[]>([]);
  const [presented, setPresented] = useState<PendingMcpServer | null>(null);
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
    setPresented((current) =>
      current && next.some((server) => server.name === current.name) ? current : null
    );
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
        setPresented(null);
        await load();
      } finally {
        setBusy(false);
      }
    },
    [chatStore, load, pending]
  );

  const present = useCallback((): void => {
    setPresented((current) => current ?? pending[0] ?? null);
  }, [pending]);

  return {
    pending,
    presented,
    busy,
    error,
    present,
    trust: (name) => mutate("trustMcpProjectServer", name),
    block: (name) => mutate("blockMcpProjectServer", name),
    dismissPresentation: () => setPresented(null),
    dismiss: () => {
      setPresented(null);
      setPending((prev) => prev.slice(1));
    }
  };
}
