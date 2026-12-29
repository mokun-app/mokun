// ── Unsaved-chat stash ────────────────────────────────────────────────────
// A chat gets its session file with its first user message. Until then
// everything the user set on it — the project it was created in, its working
// folder, its composer pins, its approval mode — lives only on its live scope. When the host
// disposes that scope (it lost focus while idle), the facts land here, and the
// next `openSessionScope` of the same id takes them back. A saved chat never
// needs this: its record carries them.
import type { ApprovalMode, SessionComposerPins } from "@mokun/runtime";

import type { SessionScope } from "./session-scope.js";

export interface UnsavedSessionFacts {
  workspaceOverride: string | null;
  workingFolder: string | null;
  pins: SessionComposerPins;
  approvalMode?: ApprovalMode | undefined;
}

/** Abandoned empty chats are cheap but unbounded; keep the most recent ones. @provenance cap */
const MAX_UNSAVED_SESSIONS = 64;

export class UnsavedSessionStash {
  private readonly facts = new Map<string, UnsavedSessionFacts>();

  /** Keep a disposed, never-saved chat's facts. */
  keep(scope: Pick<SessionScope, "sessionId"> & UnsavedSessionFacts): void {
    this.facts.delete(scope.sessionId);
    this.facts.set(scope.sessionId, {
      workspaceOverride: scope.workspaceOverride,
      workingFolder: scope.workingFolder,
      pins: scope.pins,
      approvalMode: scope.approvalMode
    });
    for (const oldest of this.facts.keys()) {
      if (this.facts.size <= MAX_UNSAVED_SESSIONS) break;
      this.facts.delete(oldest);
    }
  }

  peek(sessionId: string): UnsavedSessionFacts | undefined {
    return this.facts.get(sessionId);
  }

  /** The chat is live again (its scope owns the facts) or deleted. */
  forget(sessionId: string): void {
    this.facts.delete(sessionId);
  }
}
