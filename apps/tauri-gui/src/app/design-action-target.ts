/**
 * The target an async Design action started on. Every completion that applies
 * a result after an `await` (a list read, a save, an export, a notice) checks
 * that the project, chat, page and shown version it started on are still the
 * ones on screen; a result for anything else is dropped, and a message
 * remembers what it was about and shows only there.
 *
 * One mechanism for every Design hook: `useActionTarget` captures the current
 * target key when an action starts (`begin`), `useTargetLine` stores an error
 * or notice under the key it belongs to.
 */

import { useCallback, useRef, useState } from "react";

/** What the user is looking at, as one string; equal keys are the same target. */
export function designTargetKey(parts: {
  projectId?: string | null | undefined;
  sessionId?: string | null | undefined;
  ref?: string | null | undefined;
  version?: string | null | undefined;
}): string {
  return JSON.stringify([
    parts.projectId ?? null,
    parts.sessionId ?? null,
    parts.ref ?? null,
    parts.version ?? null
  ]);
}

/** The target captured when an action started. */
export interface ActionGuard {
  readonly key: string;
  /** The captured target is still the one on screen. */
  current: () => boolean;
}

/** `begin()` captures the target current at the call; keep the guard across awaits. */
export function useActionTarget(key: string): () => ActionGuard {
  const latest = useRef(key);
  latest.current = key;
  return useCallback((): ActionGuard => {
    const captured = latest.current;
    return { key: captured, current: () => latest.current === captured };
  }, []);
}

/** A line of text (an error, a confirmation) that belongs to one target. */
export interface TargetLine {
  /** The text, only while its target is the current one. */
  text: string | null;
  /** Show `text` for the guarded target (the current one without a guard); null clears. */
  set: (text: string | null, guard?: ActionGuard) => void;
}

export function useTargetLine(key: string): TargetLine {
  const latest = useRef(key);
  latest.current = key;
  const [line, setLine] = useState<{ key: string; text: string } | null>(null);
  const set = useCallback((text: string | null, guard?: ActionGuard): void => {
    if (text !== null) setLine({ key: guard?.key ?? latest.current, text });
    // A guarded clear of an earlier target never wipes the line another target now owns.
    else setLine((prev) => (guard && prev && prev.key !== guard.key ? prev : null));
  }, []);
  return { text: line && line.key === key ? line.text : null, set };
}

/** What an action hook needs to run for one target: the guard, and the error and notice lines. */
export interface ActionLines {
  begin: () => ActionGuard;
  error: TargetLine;
  notice: TargetLine;
}

export function useActionLines(key: string): ActionLines {
  return { begin: useActionTarget(key), error: useTargetLine(key), notice: useTargetLine(key) };
}
