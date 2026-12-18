/**
 * The import flow's one state machine: chooser → paste or archive → review →
 * kept. The review's choices are the screens' own; this owns where the user
 * is, the preview in hand and the single request in flight.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ImportApp,
  ImportChatChoice,
  ImportCommitParams,
  ImportCommitted,
  ImportPreview,
  ImportPreviewOutcome
} from "../../domain/import-preview.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ImportContext, ImportDeps } from "./import-deps.js";

export type ImportScreen = "choose" | "paste" | "review" | "archive";

/** What the archive screen decided; the review adds the rest. */
export interface ArchiveChoice {
  chats: ImportChatChoice;
  projectIds: string[];
  learn?: { provider: string; model: string } | undefined;
}

/** What a kept import brought, for the host's summary. */
export interface ImportKept {
  app: ImportApp;
  profile: boolean;
  committed: ImportCommitted;
  /** "Import more": the flow starts over instead of ending. */
  more: boolean;
  /** Chats the learning pass reads (0 when it did not start). */
  learningChats: number;
}

export interface ImportFlow {
  screen: ImportScreen;
  preview: ImportPreview | null;
  archive: ArchiveChoice | null;
  context: ImportContext | null;
  busy: boolean;
  error: string | null;
  showPaste: () => void;
  back: () => void;
  submitPaste: (text: string, app: ImportApp | undefined) => Promise<void>;
  pick: (kind: "files" | "folder", add: boolean) => Promise<void>;
  /** The files just dropped on the chooser's zone: the same read the picker starts. */
  drop: () => Promise<void>;
  /** The archive's choices: on to the review when it has memories, else keep now. */
  continueArchive: (choice: ArchiveChoice, learningChats: number) => Promise<void>;
  keep: (params: ImportCommitParams, options: { profile: boolean; more: boolean }) => Promise<void>;
}

const NO_CONTEXT: ImportContext = { model: null, chatSpaceMemory: false };

export function useImportFlow(deps: ImportDeps, onKept: (kept: ImportKept) => void): ImportFlow {
  const [screen, setScreen] = useState<ImportScreen>("choose");
  const [source, setSource] = useState<"paste" | "archive">("paste");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [archive, setArchive] = useState<ArchiveChoice | null>(null);
  const [context, setContext] = useState<ImportContext | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const learningChats = useRef(0);
  const depsRef = useRef(deps);
  depsRef.current = deps;

  useEffect(() => {
    let cancelled = false;
    void depsRef.current
      .context()
      .then((value) => {
        if (!cancelled) setContext(value);
      })
      .catch(() => {
        if (!cancelled) setContext(NO_CONTEXT);
      });
    return () => {
      cancelled = true;
      depsRef.current.forget();
    };
  }, []);

  const run = useCallback(async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(unknownErrorMessage(failure, uiText("importAssistants.paste.readFailed")));
    } finally {
      setBusy(false);
    }
  }, []);

  const adopt = useCallback((outcome: ImportPreviewOutcome, from: "paste" | "archive"): void => {
    if (outcome.kind === "cancelled") return;
    if (outcome.kind === "refused") {
      setError(outcome.error);
      return;
    }
    setPreview(outcome.preview);
    setSource(from);
    setArchive(null);
    setScreen(from === "paste" ? "review" : "archive");
  }, []);

  const keep = useCallback<ImportFlow["keep"]>(
    (params, options) =>
      run(async () => {
        if (!preview) return;
        const outcome = await deps.commit(params);
        if (outcome.kind === "refused") {
          setError(outcome.error);
          return;
        }
        onKept({
          app: preview.app,
          profile: options.profile,
          committed: outcome.committed,
          more: options.more,
          learningChats: outcome.committed.learning ? learningChats.current : 0
        });
        if (options.more) {
          setPreview(null);
          setArchive(null);
          setScreen("choose");
        }
      }),
    [run, deps, preview, onKept]
  );

  return {
    screen,
    preview,
    archive,
    context,
    busy,
    error,
    showPaste: () => {
      setError(null);
      setScreen("paste");
    },
    back: () => {
      setError(null);
      setScreen((current) => (current === "review" && source === "archive" ? "archive" : "choose"));
    },
    submitPaste: (text, app) => run(async () => adopt(await deps.previewPaste(text, app), "paste")),
    pick: (kind, add) =>
      run(async () => {
        if (deps.pick) adopt(await deps.pick(kind, add), "archive");
      }),
    drop: () =>
      run(async () => {
        if (deps.drop) adopt(await deps.drop.read(false), "archive");
      }),
    continueArchive: async (choice, chatCount) => {
      learningChats.current = choice.learn ? chatCount : 0;
      setArchive(choice);
      if (preview && preview.memories.length > 0) {
        setError(null);
        setScreen("review");
        return;
      }
      if (!preview) return;
      await keep(
        {
          previewId: preview.previewId,
          memories: [],
          projectIds: choice.projectIds,
          chats: choice.chats,
          ...(choice.learn ? { learn: choice.learn } : {})
        },
        { profile: false, more: false }
      );
    },
    keep
  };
}
