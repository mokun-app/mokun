// ── Crash marker ───────────────────────────────────────────────────────────
// A file that says "a run is live in this chat", written on the run's rising
// edge and removed on its end: a marker whose writer is gone is a cut-off run.
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { processIsAlive, writeFileAtomic } from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SessionScope, SessionScopeHooks } from "./session-scope.js";

/** What this process knows about the runs of one scope. */
export interface ScopeRunState {
  /** This process wrote the crash marker (a run is live here). */
  markerOwned: boolean;
  /** A run of this chat started in this process (its scratch folder is ours). */
  ranHere: boolean;
}

/**
 * A crash marker whose writer is gone: tell the user this chat's last run was
 * cut off. Markers live in the shared sessions directory, so a marker of a
 * peer process still running this chat (phone + Mac) is left alone.
 */
export function surfaceInterruptedRun(ctx: GuiRuntimeContext, scope: SessionScope): void {
  if (!existsSync(scope.crashMarkerPath) || !crashMarkerIsStale(ctx, scope)) return;
  removeCrashMarker(scope);
  scope.store.applyNotice("run_interrupted", {});
}

/** Another process is running a turn in this chat right now. */
export function peerRunsChat(ctx: GuiRuntimeContext, scope: SessionScope): boolean {
  const state = scope.store.getState();
  if (state.generating || state.isLoading) return false;
  return existsSync(scope.crashMarkerPath) && !crashMarkerIsStale(ctx, scope);
}

function crashMarkerIsStale(ctx: GuiRuntimeContext, scope: SessionScope): boolean {
  let marker: { pid?: unknown; startedAt?: unknown };
  try {
    marker = JSON.parse(readFileSync(scope.crashMarkerPath, "utf8")) as typeof marker;
  } catch (error) {
    console.debug(`[gui-server] unreadable crash marker ${scope.sessionId}:`, error);
    return true;
  }
  if (typeof marker.pid === "number") return !processIsAlive(marker.pid);
  // Pre-pid marker: only one written before this process booted is stale.
  return typeof marker.startedAt !== "number" || marker.startedAt < ctx.bootStartedAt;
}

export function removeCrashMarker(scope: SessionScope): void {
  if (!existsSync(scope.crashMarkerPath)) return;
  try {
    unlinkSync(scope.crashMarkerPath);
  } catch (error) {
    console.debug(`[gui-server] crash marker ${scope.sessionId} not removed:`, error);
  }
}

/** Crash marker while a run is live; run edges to the host (idle fork, idle disposal). */
export function watchRunEdges(
  scope: SessionScope,
  internal: ScopeRunState,
  hooks: SessionScopeHooks
): () => void {
  let wasGenerating = scope.store.getState().generating;
  return scope.store.subscribe((state) => {
    if (state.generating && !wasGenerating) {
      internal.markerOwned = true;
      internal.ranHere = true;
      try {
        writeFileAtomic(
          scope.crashMarkerPath,
          JSON.stringify({ sessionId: scope.sessionId, startedAt: Date.now(), pid: process.pid })
        );
      } catch (error) {
        console.debug(`[gui-server] crash marker ${scope.sessionId} not written:`, error);
      }
      wasGenerating = true;
      hooks.onRunStarted(scope);
    } else if (!state.generating && wasGenerating) {
      removeCrashMarker(scope);
      internal.markerOwned = false;
      wasGenerating = false;
      hooks.onRunEnded(scope);
    }
  });
}
