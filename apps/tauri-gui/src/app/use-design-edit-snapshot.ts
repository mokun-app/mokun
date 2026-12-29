/**
 * The drafts of an editing session and what a flush reads of them (`use-design-edit.ts`), with the
 * scope its style has: the picked element or all of its kind.
 */

import { useRef, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { DesignEditTargetView } from "../domain/design-edit.js";
import type { DesignTweakValue, DesignTweakView } from "../domain/design-tweaks.js";
import { alikePreviews } from "./design-edit-alike.js";
import {
  pendingOf,
  type DesignEditMode,
  type DraftSnapshot,
  type WrittenRecord
} from "./design-edit-flush.js";
import { NOTHING_WRITTEN, type WrittenDrafts } from "./design-edit-requests.js";
import { useDesignAlike } from "./use-design-alike.js";
import type { EditPreviews } from "./use-design-edit-previews.js";

/** The unsaved values of the session and what its flushes already wrote. */
export function useDraftState() {
  const [text, setText] = useState("");
  const [runs, setRuns] = useState<string[] | null>(null);
  const [style, setStyle] = useState<Record<string, string>>({});
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [tweaks, setTweaks] = useState<Record<string, DesignTweakValue>>({});
  const [written, setWritten] = useState<WrittenDrafts>(NOTHING_WRITTEN);
  return {
    text,
    setText,
    runs,
    setRuns,
    style,
    setStyle,
    tokens,
    setTokens,
    tweaks,
    setTweaks,
    written,
    setWritten
  };
}

/** The value of this render, for callbacks that run later. */
function useLatest<T>(value: T): { current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

export function useDraftSnapshot(input: {
  chatStore: ChatStore;
  page: { sessionId: string; ref: string; modifiedAt?: number } | null;
  mode: DesignEditMode;
  target: DesignEditTargetView | null;
  tweaks: readonly DesignTweakView[];
  drafts: ReturnType<typeof useDraftState>;
  session: { current: number };
  record: { current: WrittenRecord };
  previews: EditPreviews;
  flush: () => Promise<boolean>;
}) {
  const { mode, target, drafts } = input;
  const scope = useDesignAlike({
    chatStore: input.chatStore,
    page: input.page,
    owner: input.session.current,
    target: mode === "editing" ? target : null,
    written: drafts.written,
    draft: drafts.style,
    record: input.record,
    setWritten: drafts.setWritten,
    setDraft: drafts.setStyle,
    previews: input.previews,
    flush: input.flush
  });
  // What the next flush reads: the newest drafts, whichever render the flush was started in.
  const snapshot: DraftSnapshot = {
    mode,
    target,
    tweaks: input.tweaks,
    style: drafts.style,
    text: drafts.text,
    runs: drafts.runs,
    tokens: drafts.tokens,
    tweakDrafts: drafts.tweaks,
    alike: scope.write
  };
  return {
    scope,
    previews: alikePreviews(input.previews, scope.write),
    latest: useLatest(snapshot),
    targetRef: useLatest(target),
    hasDrafts: pendingOf(snapshot, drafts.written).length > 0
  };
}
