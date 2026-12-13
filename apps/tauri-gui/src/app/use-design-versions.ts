/**
 * A design page's earlier versions (Swift `DesignVersionsStore`): the checkpoint plane's state before every run
 * that changed the page, newest first. Showing one loads the native frame
 * with `version=<runId>` (the runtime serves that state's bytes at the
 * page's own URL, so its assets resolve); restoring writes it back as a
 * change of its own (undoable, so no confirmation) and the frame follows the
 * new file. The list is read again on every open and answers only for the
 * page it was asked for.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";
import { designTargetKey, useActionTarget, useTargetLine } from "./design-action-target.js";

export interface DesignVersionView {
  runId: string;
  label: string;
  startedAt: number;
  /** Who made the change this version precedes, and what kind of change it was (`designPageHistory`'s words); absent from an older runtime. */
  by?: "user" | "mokun";
  kind?: string;
  /** The file as it was; absent when that run created the page. */
  snapshotPath?: string;
}

export function readDesignVersions(value: unknown): DesignVersionView[] {
  const list = isRecord(value) && Array.isArray(value.versions) ? value.versions : [];
  return list.flatMap((entry) =>
    isRecord(entry) && typeof entry.runId === "string" && typeof entry.label === "string"
      ? [
          {
            runId: entry.runId,
            label: entry.label,
            startedAt: typeof entry.startedAt === "number" ? entry.startedAt : 0,
            ...(entry.by === "user" || entry.by === "mokun" ? { by: entry.by } : {}),
            ...(typeof entry.kind === "string" && entry.kind ? { kind: entry.kind } : {}),
            ...(typeof entry.snapshotPath === "string" ? { snapshotPath: entry.snapshotPath } : {})
          }
        ]
      : []
  );
}

export interface DesignVersions {
  open: boolean;
  versions: DesignVersionView[];
  /** The list is being read (the panel says so instead of "no earlier version"). */
  loading: boolean;
  /** A restore is on its way: its buttons wait. */
  restoring: boolean;
  /** The version (`runId`) the frame shows instead of the current page; null: the current page. */
  shown: string | null;
  /** The shown earlier version (the History banner's subject); null on the current page. */
  shownVersion: DesignVersionView | null;
  error: string | null;
  dismissError: () => void;
  toggle: () => void;
  close: () => void;
  show: (version: DesignVersionView) => void;
  /** Shows the page as it was before the run `runId` (a Mokun change's tag): the list is read so the banner can name it. */
  showRun: (runId: string) => void;
  showCurrent: () => void;
  restore: (version: DesignVersionView) => Promise<void>;
}

export function useDesignVersions(input: {
  chatStore: ChatStore;
  page: { sessionId: string; ref: string; modifiedAt?: number } | null;
  /** The owner decides whether the list is read (the page panel's History tab); absent: `toggle` does. */
  listing?: boolean | undefined;
}): DesignVersions {
  const { chatStore, page } = input;
  const sessionId = page?.sessionId;
  const ref = page?.ref;
  const key = designTargetKey({ sessionId, ref });
  const beginAction = useActionTarget(key);
  const line = useTargetLine(key);
  const setLine = line.set;
  // The panel and the shown version belong to the page they were opened on.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [shownAt, setShownAt] = useState<{ key: string; runId: string } | null>(null);
  const open = input.listing ?? openFor === key;
  const shown = shownAt && shownAt.key === key ? shownAt.runId : null;
  const [listed, setListed] = useState<{ key: string; versions: DesignVersionView[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const restoringRef = useRef(false);
  const reads = useRef(0);
  useEffect(() => setLoading(false), [key]);
  // A new write shows the current page again (the preview follows it): no
  // earlier version is on screen any more.
  useEffect(() => setShownAt(null), [page?.modifiedAt]);
  const setOpen = (now: boolean): void => setOpenFor(now ? key : null);
  const setShown = (runId: string | null): void =>
    setShownAt(runId === null ? null : { key, runId });

  const call = useCallback(
    async (
      method: string,
      params: Record<string, unknown>,
      guard: ReturnType<typeof beginAction>
    ): Promise<unknown> => {
      if (!sessionId) return null;
      const outcome = await chatStore.executeRaw(method, params, { sessionId });
      if (!guard.current()) return null;
      if (outcome.kind !== "ok") {
        setLine(outcome.message, guard);
        return null;
      }
      if (isRecord(outcome.result) && outcome.result.success === false) {
        setLine(
          typeof outcome.result.error === "string" && outcome.result.error
            ? outcome.result.error
            : uiText("app.errors.requestFailed"),
          guard
        );
        return null;
      }
      setLine(null, guard);
      return outcome.result;
    },
    [chatStore, sessionId, setLine]
  );

  // The panel always shows the list of the page it was opened on, read fresh.
  const load = useCallback(async (): Promise<void> => {
    if (!ref) return;
    const guard = beginAction();
    const mine = ++reads.current;
    setLoading(true);
    const result = await call("listDesignPageVersions", { ref }, guard);
    if (!guard.current() || mine !== reads.current) return;
    setLoading(false);
    // A failed re-read keeps the last good list: the version on screen stays named.
    if (result) setListed({ key: guard.key, versions: readDesignVersions(result) });
  }, [ref, beginAction, call]);

  // The list follows the page while the panel is open (a run wrote a new version).
  useEffect(() => {
    if (open) void load();
  }, [open, page?.modifiedAt, load]);

  const versions = listed && listed.key === key ? listed.versions : [];

  return {
    open,
    versions,
    loading,
    restoring,
    shown,
    shownVersion: versions.find((version) => version.runId === shown) ?? null,
    error: line.text,
    dismissError: () => setLine(null),
    toggle: () => {
      if (open || !page) {
        setOpen(false);
        return;
      }
      setLoading(true);
      setOpen(true);
    },
    close: () => setOpen(false),
    // A run that created the page has no earlier bytes to show.
    show: (version) => {
      if (version.snapshotPath) setShown(version.runId);
    },
    showRun: (runId) => {
      setShown(runId);
      void load();
    },
    showCurrent: () => setShown(null),
    restore: async (version) => {
      if (!ref || restoringRef.current) return;
      restoringRef.current = true;
      setRestoring(true);
      const guard = beginAction();
      try {
        const result = await call("restoreDesignPageVersion", { ref, runId: version.runId }, guard);
        if (!result || !guard.current()) return;
        setShown(null);
        setOpen(false);
      } finally {
        restoringRef.current = false;
        setRestoring(false);
      }
    }
  };
}
