/**
 * Connection lifecycle projection for the native runtime bridge.
 *
 * `sidecar.rs` owns spawn/attach/stop and `runtime_connection.rs` owns the
 * credential-bearing transport; this store only projects their UI status
 * (CONTRACTS.md). RuntimeClient is the only active lifecycle owner; this
 * reducer provides its stale-identity and single-flight transitions. Backoff
 * and cancellation stay in RuntimeClient, not in a second controller.
 *
 * Pure transitions over an immutable snapshot — the React subscription
 * boundary arrives with the application stores in the Phase B slice.
 */

import type { RuntimeConnectionInfo } from "@mokun/runtime/ipc/browser";

export type ConnectionLifecycleState =
  | { state: "idle" }
  | { state: "connecting" }
  | { state: "ready"; info: RuntimeConnectionInfo }
  | { state: "degraded"; info: RuntimeConnectionInfo; reason: string }
  | { state: "reconnecting"; previousConnectionId: string | null }
  | { state: "failed"; message: string }
  | { state: "incompatible"; message: string }
  | { state: "stopped" };

export interface ConnectionStoreSnapshot {
  lifecycle: ConnectionLifecycleState;
  /** Last transition label for diagnostics. Never carries credentials. */
  lastTransition: string | null;
  activeConnectionId: string | null;
}

export const INITIAL_CONNECTION_STORE: ConnectionStoreSnapshot = {
  lifecycle: { state: "idle" },
  lastTransition: null,
  activeConnectionId: null
};

export type ConnectionStoreEvent =
  | { type: "connectStarted" }
  | { type: "connected"; info: RuntimeConnectionInfo }
  | { type: "streamInvalidated"; connectionId: string; reason: string }
  | { type: "transportLost"; connectionId: string; reason: string }
  | { type: "reconnectRequested" }
  | { type: "connectFailed"; message: string }
  | { type: "incompatible"; message: string }
  | { type: "disconnected"; connectionId: string };

function withTransition(
  snapshot: ConnectionStoreSnapshot,
  lifecycle: ConnectionLifecycleState,
  activeConnectionId: string | null,
  lastTransition: string
): ConnectionStoreSnapshot {
  return { lifecycle, activeConnectionId, lastTransition };
}

/**
 * Apply one lifecycle event. Returns the input snapshot reference when the
 * event is ignored (single-flight guard or stale connection), so subscribers
 * can bail out.
 */
export function connectionTransition(
  snapshot: ConnectionStoreSnapshot,
  event: ConnectionStoreEvent
): ConnectionStoreSnapshot {
  const current = snapshot.lifecycle.state;

  switch (event.type) {
    case "connectStarted": {
      if (current === "connecting" || current === "reconnecting" || current === "ready") {
        return snapshot;
      }
      if (current === "degraded") {
        return withTransition(
          snapshot,
          { state: "reconnecting", previousConnectionId: snapshot.activeConnectionId },
          null,
          "connectStarted"
        );
      }
      return withTransition(snapshot, { state: "connecting" }, null, "connectStarted");
    }

    case "connected": {
      if (current === "connecting" || current === "reconnecting") {
        return withTransition(
          snapshot,
          { state: "ready", info: event.info },
          event.info.connectionId,
          "connected"
        );
      }
      if (current === "ready" || current === "degraded") {
        // Re-adopt the active connection (e.g. refreshed info); a different
        // id here means a parallel controller exists — reject it.
        if (event.info.connectionId !== snapshot.activeConnectionId) return snapshot;
        const lifecycle: ConnectionLifecycleState =
          current === "ready"
            ? { state: "ready", info: event.info }
            : { state: "degraded", info: event.info, reason: stateReason(snapshot) };
        return withTransition(snapshot, lifecycle, event.info.connectionId, "connected");
      }
      // Late callback with nobody waiting (idle/stopped/failed) — stale, ignore.
      return snapshot;
    }

    case "streamInvalidated":
    case "transportLost": {
      const label = `${event.type}:${event.reason}`;
      // While (re)connecting there is exactly one attempt in flight
      // (single-flight guard), so any loss signal belongs to it — there is no
      // active id to match against yet.
      if (current === "connecting" || current === "reconnecting") {
        return withTransition(
          snapshot,
          { state: "failed", message: event.reason },
          snapshot.activeConnectionId,
          label
        );
      }
      if (event.connectionId !== snapshot.activeConnectionId) return snapshot;
      if (current === "ready") {
        const info = snapshot.lifecycle.state === "ready" ? snapshot.lifecycle.info : null;
        if (!info) return snapshot;
        return withTransition(
          snapshot,
          { state: "degraded", info, reason: event.reason },
          snapshot.activeConnectionId,
          label
        );
      }
      if (current === "degraded") {
        const info = snapshot.lifecycle.state === "degraded" ? snapshot.lifecycle.info : null;
        if (!info) return snapshot;
        return withTransition(
          snapshot,
          { state: "degraded", info, reason: event.reason },
          snapshot.activeConnectionId,
          label
        );
      }
      return snapshot;
    }

    case "reconnectRequested": {
      if (current === "degraded" || current === "failed") {
        return withTransition(
          snapshot,
          { state: "reconnecting", previousConnectionId: snapshot.activeConnectionId },
          null,
          "reconnectRequested"
        );
      }
      if (current === "idle" || current === "stopped" || current === "incompatible") {
        return withTransition(snapshot, { state: "connecting" }, null, "reconnectRequested");
      }
      return snapshot;
    }

    case "connectFailed": {
      if (current === "connecting" || current === "reconnecting") {
        return withTransition(
          snapshot,
          { state: "failed", message: event.message },
          snapshot.activeConnectionId,
          "connectFailed"
        );
      }
      return snapshot;
    }

    case "incompatible": {
      if (current === "connecting" || current === "reconnecting" || current === "failed") {
        return withTransition(
          snapshot,
          { state: "incompatible", message: event.message },
          snapshot.activeConnectionId,
          "incompatible"
        );
      }
      return snapshot;
    }

    case "disconnected": {
      if (
        snapshot.activeConnectionId !== null &&
        event.connectionId !== snapshot.activeConnectionId
      ) {
        return snapshot;
      }
      return withTransition(snapshot, { state: "stopped" }, null, "disconnected");
    }
  }
}

function stateReason(snapshot: ConnectionStoreSnapshot): string {
  return snapshot.lifecycle.state === "degraded" ? snapshot.lifecycle.reason : "unknown";
}

/** What the client tells its listeners. */
export type ConnectionStatus =
  | { state: "idle" }
  | { state: "connecting" }
  | { state: "ready"; info: RuntimeConnectionInfo }
  | { state: "reconnecting"; previousConnectionId: string | null }
  | { state: "failed"; message: string }
  | { state: "incompatible"; message: string }
  | { state: "stopped" };

export function projectStatus(lifecycle: ConnectionLifecycleState): ConnectionStatus {
  switch (lifecycle.state) {
    case "idle":
      return { state: "idle" };
    case "connecting":
      return { state: "connecting" };
    case "ready":
      return { state: "ready", info: lifecycle.info };
    case "degraded":
      return { state: "reconnecting", previousConnectionId: lifecycle.info.connectionId };
    case "reconnecting":
      return lifecycle.previousConnectionId === null
        ? { state: "reconnecting", previousConnectionId: null }
        : { state: "reconnecting", previousConnectionId: lifecycle.previousConnectionId };
    case "failed":
      return { state: "failed", message: lifecycle.message };
    case "incompatible":
      return { state: "incompatible", message: lifecycle.message };
    case "stopped":
      return { state: "stopped" };
  }
}
