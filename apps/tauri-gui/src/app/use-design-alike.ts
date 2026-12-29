/**
 * "Only this one" or all elements of its kind, for one picked element: asks the runtime which
 * elements a change to all reaches (`listAlikeDesignElements`, again after each change) and holds the
 * choice. A new selection starts at "only this one".
 */

import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { DesignEditTargetView } from "../domain/design-edit.js";
import { isRecord } from "../domain/is-record.js";
import { asAlike, type AlikeWrite } from "./design-edit-alike.js";
import type { WrittenRecord } from "./design-edit-flush.js";
import type { WrittenDrafts } from "./design-edit-requests.js";
import type { EditPreviews } from "./use-design-edit-previews.js";

export interface DesignAlike {
  /** The elements a change to all reaches, the picked one included. */
  count: number;
  /** Alike elements that set a changed property differently: left as they are. */
  kept: number;
  all: boolean;
  /** Why the wider scope is refused, in the runtime's words; null: it is offered. */
  refusal: string | null;
  /** The other elements the page outlines: while all are chosen, and before that while the choice is pointed at. */
  outlined: readonly string[];
  setAll: (all: boolean) => void;
  /** The choice is pointed at or has the focus: what "all" would reach is seen before it is chosen. */
  setPeeking: (peeking: boolean) => void;
}

interface Choice {
  owner: number;
  /** Counts the times the page was stepped back under the selection. */
  turn: number;
  all: boolean;
  landed: Readonly<Record<string, string>>;
  previous: Readonly<Record<string, string>> | null;
}

interface Found {
  key: string;
  selectors: string[];
  kept: number;
  refusal: string | null;
}

const NONE: readonly string[] = [];

const fresh = (owner: number, turn: number): Choice => ({
  owner,
  turn,
  all: false,
  landed: {},
  previous: null
});

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

/** The runtime's answer: what it found, and what the picked element sets itself. */
function readAnswer(
  result: unknown
): (Omit<Found, "key"> & { own: Record<string, string> }) | null {
  if (!isRecord(result)) return null;
  if (result.success === false) {
    if (result.code !== "edit_alike_too_many" || typeof result.error !== "string") return null;
    return { selectors: [], kept: 0, refusal: result.error, own: {} };
  }
  const own = isRecord(result.own) ? (result.own as Record<string, string>) : {};
  return {
    selectors: strings(result.selectors),
    kept: strings(result.kept).length,
    refusal: null,
    own
  };
}

/** Asks for the split again whenever the selection, the page or the changes differ. */
function useAlikeElements(input: {
  chatStore: ChatStore;
  page: { sessionId: string; ref: string; modifiedAt?: number } | null;
  selector: string | undefined;
  choice: Choice;
  changes: Readonly<Record<string, string>>;
  learn: (own: Record<string, string>) => void;
}): Found | null {
  const { chatStore, page, selector, choice, changes } = input;
  const [found, setFound] = useState<Found | null>(null);
  const key = page && selector ? `${choice.owner}/${choice.turn}/${selector}` : null;
  const asked = JSON.stringify(changes);
  useEffect(() => {
    if (!key || !page || !selector) return;
    let current = true;
    const params = {
      ref: page.ref,
      selector,
      ...(Object.keys(changes).length > 0 ? { props: { ...changes } } : {}),
      ...(choice.previous ? { previous: { ...choice.previous } } : {})
    };
    void chatStore
      .executeRaw("listAlikeDesignElements", params, { sessionId: page.sessionId })
      .then((outcome) => {
        const answer = outcome.kind === "ok" ? readAnswer(outcome.result) : null;
        if (!current || !answer) return;
        const { own, ...split } = answer;
        setFound({ key, ...split });
        if (!split.refusal) input.learn(own);
      });
    return () => {
      current = false;
    };
    // `asked` stands for the changes; what the element set before them is only read.
  }, [chatStore, key, page?.sessionId, page?.ref, page?.modifiedAt, asked]);
  return found && found.key === key ? found : null;
}

/** What the panel shows; null: nothing but this element is alike, so there is nothing to choose. */
function offered(
  found: Found | null,
  all: boolean,
  peek: readonly [boolean, (peeking: boolean) => void],
  choose: (all: boolean) => void
): DesignAlike | null {
  const count = found?.selectors.length ?? 0;
  if (!found || !(all || count > 1 || found.refusal !== null)) return null;
  return {
    count,
    kept: found.kept,
    all,
    refusal: found.refusal,
    outlined: all || peek[0] ? found.selectors.slice(1) : NONE,
    setPeeking: peek[1],
    setAll: (next) => {
      if (next !== all) choose(next);
    }
  };
}

export function useDesignAlike(input: {
  chatStore: ChatStore;
  page: { sessionId: string; ref: string; modifiedAt?: number } | null;
  /** Names the editing session: every new selection is another one. */
  owner: number;
  /** The element being edited; null: none is. */
  target: DesignEditTargetView | null;
  written: WrittenDrafts;
  draft: Readonly<Record<string, string>>;
  record: { current: WrittenRecord };
  setWritten: (written: WrittenDrafts) => void;
  setDraft: Dispatch<SetStateAction<Record<string, string>>>;
  previews: Pick<EditPreviews, "send">;
  flush: () => Promise<boolean>;
}): { alike: DesignAlike | null; write: AlikeWrite | null; forget: () => void } {
  const { owner, target, written, draft } = input;
  const [state, setState] = useState(() => fresh(owner, 0));
  const [peekedOwner, setPeekedOwner] = useState<number | null>(null);
  const choice = state.owner === owner ? state : fresh(owner, state.turn);
  const patch = (change: (current: Choice) => Partial<Choice>): void =>
    setState((prev) => {
      const current = prev.owner === owner ? prev : fresh(owner, prev.turn);
      return { ...current, ...change(current) };
    });
  // What a flush wrote stays part of the selection's changes after its drafts are gone.
  useEffect(() => {
    patch((current) => ({ landed: { ...current.landed, ...written.style } }));
  }, [written.style]);

  const changes = { ...choice.landed, ...written.style, ...draft };
  const selector = target?.anchor.selector;
  const found = useAlikeElements({
    chatStore: input.chatStore,
    page: input.page,
    selector,
    choice,
    changes,
    learn: (own) => patch((current) => ({ previous: current.previous ?? own }))
  });

  /** Choosing all writes the changes made so far again, now for every element of the kind. */
  const applyToAll = (): void => {
    patch(() => ({ all: true }));
    if (!selector || Object.keys(changes).length === 0) return;
    input.record.current.written = { ...input.record.current.written, style: {} };
    input.setWritten(input.record.current.written);
    input.setDraft(changes);
    const previous = choice.previous ?? {};
    const scope = { changes, landed: changes, previous };
    input.previews.send("style", asAlike({ kind: "style", selector, props: changes }, scope));
  };

  /** A selection made meanwhile has its own choice, which stays. */
  const onlyThis = (): void => {
    // What is pending was made for all, so it is written that way first.
    void input
      .flush()
      .then(() => setState((prev) => (prev.owner === owner ? { ...prev, all: false } : prev)));
  };
  return {
    write: choice.all
      ? {
          changes,
          landed: { ...choice.landed, ...written.style },
          previous: choice.previous ?? {}
        }
      : null,
    forget: () => setState((prev) => fresh(owner, prev.turn + 1)),
    alike: offered(
      found,
      choice.all,
      [peekedOwner === owner, (peeking) => setPeekedOwner(peeking ? owner : null)],
      (all) => (all ? applyToAll() : onlyThis())
    )
  };
}
