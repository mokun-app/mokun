import type { Lineage } from "../../tools/artifact/artifact-lineage.js";

/** One change of a page in its undo / redo history (`designPageHistory`). */
export interface DesignPageChange {
  /** The checkpoint run that recorded it (the version list's `runId`). */
  id: string;
  /** Who made it. */
  source: "user" | "model";
  /** The user's kind of change; `run` for the model's; `copy` the start of a copied page (`designPageHistory` `start`). */
  kind: "edit" | "tweak" | "restore" | "run" | "copy";
  /** The run's label: the request that started a model run, else the kind of change in English. Empty for `copy`: clients word it from `lineage`. */
  label: string;
  startedAt: number;
  /** `copy` only: where the page was copied from and at which version (`tools/artifact/artifact-lineage.ts`). */
  lineage?: Lineage;
}

/** A page's undo / redo history and restoring a version (`ipc/processors/design-page-history.ts`). */
export interface IpcDesignHistoryMethods {
  /**
   * A design page's undo / redo lists in the chat of the envelope `sessionId`,
   * for a ⌘Z menu: the changes `undoDesignPage` takes back (newest first, the
   * user's edits and the model's runs alike) and the undone ones
   * `redoDesignPage` re-applies (the one undone last first), each capped at
   * the runtime's menu length — `listDesignPageVersions` is the way further
   * back. `busy`: the chat is running, undo and redo answer `page_busy`.
   * `intact` false: something else wrote the page since its newest change,
   * undo and redo answer `stale`. `start`: present when the page is a copy —
   * the history's oldest entry, a `copy` change derived from the page's lineage
   * (`startedAt` = the copy time). It is not a step: never in `changes` or
   * `redo`, never undone.
   */
  designPageHistory: {
    params: { ref: string };
    result: {
      success: boolean;
      changes?: DesignPageChange[];
      redo?: DesignPageChange[];
      busy?: boolean;
      intact?: boolean;
      start?: DesignPageChange;
      error?: string;
      code?: string;
    };
  };
  /**
   * Take the newest change of a page back (the page as it was before it),
   * whoever made it. Written as a change of its own, so `redoDesignPage` and
   * the version list see it. `expectedId`: the `id` of the change the client
   * shows as next — another one answers `stale` and nothing is written.
   * Codes: `page_busy` (the chat is running), `nothing_to_undo`, `stale`
   * (the page changed outside its recorded history), `version_unavailable`,
   * `page_not_found` (also a page outside the chat), `save_failed`.
   */
  undoDesignPage: {
    params: { ref: string; expectedId?: string };
    result: {
      success: boolean;
      /** The change taken back. */
      change?: DesignPageChange;
      modifiedAtMs?: number;
      error?: string;
      code?: string;
    };
  };
  /**
   * Re-apply the change `undoDesignPage` took back last. Any other change of
   * the page since ends what can be redone. Codes as `undoDesignPage`, with
   * `nothing_to_redo`.
   */
  redoDesignPage: {
    params: { ref: string; expectedId?: string };
    result: {
      success: boolean;
      change?: DesignPageChange;
      modifiedAtMs?: number;
      error?: string;
      code?: string;
    };
  };
  /**
   * Write an earlier version back (a checkpointed change itself, so it can be
   * undone); a code session's mockup is written in its workspace.
   */
  restoreDesignPageVersion: {
    params: { ref: string; runId: string };
    result: { success: boolean; modifiedAtMs?: number; error?: string; code?: string };
  };
}
