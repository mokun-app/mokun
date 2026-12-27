/**
 * Runtime connection presentation — the one wording table for every place
 * that reports the connection: the chat column's state (`RuntimeConnectionState`),
 * the sidebar switcher dot and the Session popover. Rules C5 (what happened +
 * the next step) and P1 (state, not UI).
 *
 * A pending connect stays quiet for `CONNECT_GRACE_MS` (owned by the runtime
 * client); `failed` / `incompatible` / `stopped` show at once — the client
 * reports `failed` only after its bounded reconnect gave up.
 */

import type { StoreConnectionStatus } from "../chat-store-view.js";
import { CONNECT_GRACE_MS } from "../../infrastructure/runtime/runtime-client.js";
import type { RuntimeFailureCode } from "../../domain/runtime-failure.js";
import { uiText } from "../../i18n/ui-text.js";

/** Short label (tooltips, Session popover); also the title of a settled notice. */
export function connectionLabel(connection: StoreConnectionStatus | undefined): string {
  switch (connection) {
    case "ready":
      return uiText("app.domain.connection.ready");
    case "idle":
    case "connecting":
      return uiText("app.domain.connection.connecting");
    case "reconnecting":
      return uiText("app.domain.connection.reconnecting");
    case "failed":
      return uiText("app.domain.connection.failed");
    case "incompatible":
      return uiText("app.domain.connection.incompatible");
    case "stopped":
      return uiText("app.domain.connection.stopped");
    default:
      return uiText("app.domain.connection.none");
  }
}

/** Still on its way: not ready, not given up. */
export function isPendingConnection(connection: StoreConnectionStatus | undefined): boolean {
  return connection === "idle" || connection === "connecting" || connection === "reconnecting";
}

export type ConnectionNoticeKind =
  "opening" | "slow" | "failed" | "incompatible" | "stopped" | "asleep";

export interface ConnectionNotice {
  kind: ConnectionNoticeKind;
  title: string;
  detail: string;
  /** `alert` announces a failure; a slow or stopped runtime is a status. */
  role: "alert" | "status";
  glyph: string;
}

const DETAIL: Record<ConnectionNoticeKind, string> = {
  opening: "",
  slow: uiText("app.domain.connection.detail.slow"),
  failed: uiText("app.domain.connection.detail.failed"),
  incompatible: uiText("app.domain.connection.detail.incompatible"),
  stopped: uiText("app.domain.connection.detail.stopped"),
  asleep: uiText("app.domain.connection.detail.asleep")
};

/** A failure the shell named says its own next step. */
const FAILURE_DETAIL: Record<RuntimeFailureCode, string> = {
  protocol_mismatch: uiText("app.domain.connection.detail.otherVersion"),
  sandbox_floor: uiText("app.domain.connection.detail.otherWithoutSandbox"),
  unreachable: uiText("app.domain.connection.detail.otherSilent")
};

const GLYPH: Record<ConnectionNoticeKind, string> = {
  opening: "folder-open",
  slow: "hourglass",
  failed: "plug",
  incompatible: "warning",
  stopped: "plug",
  asleep: "moon"
};

function notice(
  kind: ConnectionNoticeKind,
  title: string,
  failure: RuntimeFailureCode | null = null
): ConnectionNotice {
  return {
    kind,
    title,
    detail: failure ? FAILURE_DETAIL[failure] : DETAIL[kind],
    role: kind === "failed" || kind === "incompatible" ? "alert" : "status",
    glyph: GLYPH[kind]
  };
}

/**
 * Which connection state the chat shows: `null` while connected or within the
 * grace period of a pending connect — except that a project's runtime being
 * opened says so at once (`opening`: the project's name; Swift
 * `MokunModeTransitionSkeleton` `.project`). `pendingForMs` is how long the
 * connection has been pending without a break (0 when it is not pending).
 */
export function connectionNotice(
  connection: StoreConnectionStatus | undefined,
  pendingForMs: number,
  graceMs: number = CONNECT_GRACE_MS,
  opening?: string,
  failure: RuntimeFailureCode | null = null,
  /** The person put the runtime to sleep: a state with a way to wake it, not a failure. */
  asleep = false
): ConnectionNotice | null {
  if (asleep && connection === "stopped") return notice("asleep", uiText("chatTree.code.asleep"));
  switch (connection) {
    case "ready":
      return null;
    case "failed":
    case "incompatible":
    case "stopped":
      return notice(connection, connectionLabel(connection), failure);
    default:
      if (pendingForMs >= graceMs) return notice("slow", uiText("app.domain.connection.slowTitle"));
      // A dropped connection coming back is not a project being opened.
      return opening && connection !== "reconnecting"
        ? notice("opening", uiText("app.domain.connection.opening", { name: opening }))
        : null;
  }
}
