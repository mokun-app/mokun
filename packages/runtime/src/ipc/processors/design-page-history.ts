/**
 * One undo / redo per design page, whoever changed it last. The history is the
 * checkpoint plane's own (`checkpoints/checkpoint-file-history.ts`: the runs of
 * this chat that touched the page, the agent's and the user's); undo and redo
 * write the earlier state back through the Design tab's one user-write path
 * (`design-page-edit.ts` `writeDesignPage`), so the step is itself a recorded
 * run, the version list and the change feed see it, and a redo is the pre-image
 * of the undo. Nothing is written while the chat is running (the model's
 * writes are never raced) or once the page holds something its history did
 * not leave. Failures are typed (`designFailure`), never thrown.
 */

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";

import { type Lineage } from "../../tools/artifact/artifact-lineage.js";
import { pageLineage } from "../../tools/artifact/artifact-lineage-entries.js";
import {
  runAuthor,
  type FileChange,
  type FileHistory
} from "../../checkpoints/checkpoint-file-history.js";
import { designFailure } from "../../design/design-error.js";
import { designResultOutcome, timedDesignMoment } from "../../design/design-moments.js";
import { runSerialized } from "../../utils/keyed-serial.js";
import { isRecord } from "../../utils/unknown-record.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_DESIGN_HISTORY_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";
import type { DesignPageChange } from "../protocol/design.js";
import { changeKind } from "./design-change-wire.js";
import {
  designMomentSink,
  isHtmlRef,
  resolveReviewPage,
  writeDesignPage,
  type ReviewPage
} from "./design-page-access.js";

const handled = (result: unknown): IpcActionResult => ({ handled: true, result });

/**
 * How many steps `designPageHistory` lists each way: a ⌘Z menu, not the
 * archive — the version list goes further back.
 * @provenance design
 */
export const DESIGN_PAGE_HISTORY_LIMIT = 10;

/** A history method runs against ONE conversation for its whole duration (see `pinConversation` in the request processor). */
function pinConversation(deps: IpcServerDeps): IpcServerDeps {
  return Object.create(deps, {
    store: { value: deps.store },
    agentController: { value: deps.agentController },
    checkpointManager: { value: deps.checkpointManager }
  }) as IpcServerDeps;
}

const NO_HISTORY: FileHistory = { undo: [], redo: [], intact: false };

function toWire(change: FileChange): DesignPageChange {
  const user = runAuthor(change) === "user";
  return {
    id: change.runId,
    source: user ? "user" : "model",
    kind: changeKind(change),
    label: change.label,
    startedAt: change.startedAt
  };
}

/** The first entry of a copied page's history: the copy itself, as data (`label` stays empty, clients word it from `lineage`). */
function copyEntry(lineage: Lineage): DesignPageChange {
  return {
    id: "lineage",
    source: "user",
    kind: "copy",
    label: "",
    startedAt: Date.parse(lineage.at) || 0,
    lineage
  };
}

export async function handleDesignPageHistoryAction(
  context: { deps: IpcServerDeps },
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_DESIGN_HISTORY_METHODS.has(method as IpcMethod)) return { handled: false };
  const deps = pinConversation(context.deps);
  const args = isRecord(params) ? params : {};
  const manager = deps.checkpointManager;
  if (!isHtmlRef(args.ref)) return handled(designFailure("invalid_params"));
  if (!manager?.fileHistory) return handled(designFailure("unavailable"));
  const sessionId = deps.store.getState().sessionId;
  let page: ReviewPage;
  try {
    page = resolveReviewPage(deps, sessionId, args.ref);
    if (!existsSync(page.abs)) return handled(designFailure("page_not_found"));
  } catch {
    return handled(designFailure("page_not_found"));
  }
  if (method === "designPageHistory") {
    const history = manager.fileHistory(page.abs);
    // A code mockup lives in the workspace and is never a copied unit.
    const copied = page.area === "workspace" ? null : pageLineage(page, sessionId);
    return handled({
      success: true,
      changes: history.undo.slice(0, DESIGN_PAGE_HISTORY_LIMIT).map(toWire),
      redo: history.redo.slice(0, DESIGN_PAGE_HISTORY_LIMIT).map((step) => toWire(step.change)),
      busy: deps.store.getState().generating,
      intact: history.intact,
      ...(copied ? { start: copyEntry(copied) } : {})
    });
  }
  const direction = method === "undoDesignPage" ? "undo" : "redo";
  const expectedId = typeof args.expectedId === "string" ? args.expectedId : undefined;
  const readHistory = (): FileHistory => manager.fileHistory?.(page.abs) ?? NO_HISTORY;
  return timedDesignMoment(
    designMomentSink(deps),
    "history_step",
    () =>
      runSerialized(page.abs, () =>
        step({ deps, sessionId, page, readHistory }, direction, expectedId)
      ),
    (answer) => ({ ...designResultOutcome(answer), variant: direction })
  );
}

/** One undo or redo; runs alone for its path, so the history it read is the one it writes over. */
async function step(
  target: {
    deps: IpcServerDeps;
    sessionId: string;
    page: ReviewPage;
    readHistory: () => FileHistory;
  },
  direction: "undo" | "redo",
  expectedId: string | undefined
): Promise<IpcActionResult> {
  const { deps, sessionId, page } = target;
  if (deps.store.getState().generating) return handled(designFailure("page_busy"));
  const history = target.readHistory();
  const next =
    direction === "undo"
      ? history.undo[0] && { change: history.undo[0], source: history.undo[0].snapshotPath }
      : history.redo[0] && { change: history.redo[0].change, source: history.redo[0].snapshotPath };
  if (!next)
    return handled(designFailure(direction === "undo" ? "nothing_to_undo" : "nothing_to_redo"));
  if (!history.intact || (expectedId !== undefined && expectedId !== next.change.runId)) {
    return handled(designFailure("stale"));
  }
  let current: string;
  let content: string;
  try {
    current = await readFile(page.abs, "utf8");
  } catch {
    return handled(designFailure("page_not_found"));
  }
  try {
    content = await readFile(next.source, "utf8");
  } catch {
    return handled(designFailure("version_unavailable"));
  }
  const written = await writeDesignPage(
    deps,
    sessionId,
    page,
    content,
    {
      label:
        direction === "undo"
          ? "Undo a change in the Design tab"
          : "Redo a change in the Design tab",
      change: direction
    },
    current
  );
  if (written.conflict)
    return handled(designFailure("stale", { modifiedAtMs: written.modifiedAtMs }));
  if (!written.success) return handled(designFailure("save_failed"));
  deps.notifyWorkspaceFilesChanged?.([page.abs]);
  return handled({
    success: true,
    change: toWire(next.change),
    modifiedAtMs: written.modifiedAtMs
  });
}
