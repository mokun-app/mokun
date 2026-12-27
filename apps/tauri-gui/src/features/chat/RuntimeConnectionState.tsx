/**
 * The chat column's runtime-connection state (C5): what happened and Retry.
 * An empty chat shows it in place of the welcome card (`EmptyState`); a chat
 * with a transcript keeps the transcript and shows it as a notice above it
 * (P9). Wording and timing come from `application/derived/connection-notice.ts`;
 * Retry re-runs the app's connect (`useRuntimeConnection`).
 */

import { useEffect, useState, type JSX } from "react";
import type { StoreConnectionStatus } from "../../application/chat-store-view.js";
import type { RuntimeFailureCode } from "../../domain/runtime-failure.js";
import {
  connectionNotice,
  isPendingConnection,
  type ConnectionNotice
} from "../../application/derived/connection-notice.js";
import { CONNECT_GRACE_MS } from "../../infrastructure/runtime/runtime-client.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { NoticeCard } from "../interactions/NoticeCard.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { weights } from "../../ui/theme/tokens.js";

export interface ConnectionNoticeState {
  notice: ConnectionNotice | null;
  /** A user Retry is in flight: the notice stays, its button reads "Retrying…". */
  retrying: boolean;
  retry: () => void;
}

/**
 * Times the grace period of a pending connect and keeps the last notice on
 * screen while a Retry is pending, so Retry does not flash the welcome card.
 */
export function useConnectionNotice(
  view: {
    connection: StoreConnectionStatus;
    connectionFailure?: RuntimeFailureCode | null;
    asleep?: boolean;
  },
  onRetry: (() => void) | undefined,
  /** The project whose runtime is being opened: named while the connect is pending. */
  opening?: string,
  graceMs: number = CONNECT_GRACE_MS
): ConnectionNoticeState {
  const { connection, connectionFailure = null, asleep = false } = view;
  const pending = isPendingConnection(connection);
  const [pendingSince, setPendingSince] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!pending) {
      setPendingSince(null);
      return;
    }
    const start = Date.now();
    setPendingSince(start);
    setNow(start);
    const timer = setTimeout(() => setNow(Date.now()), graceMs);
    return () => clearTimeout(timer);
  }, [pending, graceMs]);

  // The notice a Retry was pressed on stays up until that attempt settles.
  const [retryNotice, setRetryNotice] = useState<ConnectionNotice | null>(null);
  useEffect(() => {
    if (!isPendingConnection(connection)) setRetryNotice(null);
  }, [connection]);

  const pendingForMs = pendingSince === null ? 0 : Math.max(0, now - pendingSince);
  const derived = connectionNotice(
    connection,
    pendingForMs,
    graceMs,
    opening,
    connectionFailure,
    asleep
  );
  const retrying = retryNotice !== null && pending;
  const notice = derived ?? (retrying ? retryNotice : null);

  const retry = (): void => {
    if (!onRetry || !notice) return;
    setRetryNotice(notice);
    onRetry();
  };
  return { notice, retrying, retry };
}

interface RuntimeConnectionStateProps {
  mode: ThemeMode;
  state: ConnectionNoticeState;
  /** `page` replaces an empty chat's welcome card; `banner` sits above a transcript. */
  layout: "page" | "banner";
  canRetry: boolean;
}

export function RuntimeConnectionState({
  mode,
  state,
  layout,
  canRetry
}: RuntimeConnectionStateProps): JSX.Element | null {
  const { notice, retrying, retry } = state;
  if (!notice) return null;
  // A runtime being opened is on its way: nothing to retry yet.
  const button =
    canRetry && notice.kind !== "opening" ? (
      <Button
        mode={mode}
        variant="primary"
        size={layout === "banner" ? "compact" : "regular"}
        disabled={retrying}
        onClick={retry}
      >
        {notice.kind === "asleep"
          ? uiText("projectHome.code.start")
          : retrying
            ? uiText("chat.common.retrying")
            : uiText("chat.common.retry")}
      </Button>
    ) : null;
  if (layout === "banner") {
    return (
      <NoticeCard
        mode={mode}
        tone={notice.role === "alert" ? "danger" : "warning"}
        role={notice.role}
        glyph={notice.glyph}
        actions={button}
      >
        {notice.detail ? (
          <>
            <strong style={{ fontWeight: weights.semibold }}>{notice.title}.</strong>{" "}
            {notice.detail}
          </>
        ) : (
          notice.title
        )}
      </NoticeCard>
    );
  }
  return (
    <EmptyState
      mode={mode}
      role={notice.role}
      glyph={notice.glyph}
      title={notice.title}
      text={notice.detail}
      action={button}
    />
  );
}
