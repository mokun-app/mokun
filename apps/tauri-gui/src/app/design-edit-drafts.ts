/**
 * The getters and setters of an editing session's style, token and tweak
 * drafts (`use-design-edit.ts`): each change updates the draft and asks for its live preview.
 */

import type { Dispatch, SetStateAction } from "react";
import type { DesignEditTargetView, DesignTokenView } from "../domain/design-edit.js";
import type { DesignTweakValue, DesignTweakView } from "../domain/design-tweaks.js";
import type { EditPreviews } from "./use-design-edit-previews.js";

type Draft = readonly [
  Readonly<Record<string, string>>,
  Dispatch<SetStateAction<Record<string, string>>>
];

/**
 * A range tweak previews this long after the last move of its slider.
 * @provenance design
 */
const TWEAK_PREVIEW_DEBOUNCE_MS = 120;

export function draftEditors(input: {
  target: DesignEditTargetView | null;
  style: Draft;
  tokens: Draft;
  tweaks: {
    list: readonly DesignTweakView[];
    drafts: Readonly<Record<string, DesignTweakValue>>;
    set: Dispatch<SetStateAction<Record<string, DesignTweakValue>>>;
  };
  previews: Pick<EditPreviews, "send">;
}): {
  styleValue: (name: string) => string;
  tokenValue: (token: DesignTokenView) => string;
  tweakDraft: (id: string) => DesignTweakValue | undefined;
  setTweak: (id: string, value: DesignTweakValue) => void;
  setStyle: (name: string, value: string) => void;
  setToken: (name: string, value: string) => void;
} {
  const { target, previews } = input;
  const [style, setStyleDraft] = input.style;
  const [tokens, setTokenDraft] = input.tokens;
  const previewStyle = (props: Record<string, string>): void => {
    if (target) previews.send("style", { kind: "style", selector: target.anchor.selector, props });
  };
  const previewTokens = (vars: Record<string, string>): void =>
    previews.send("tokens", { kind: "tokens", vars });
  return {
    styleValue: (name) => style[name] ?? target?.style[name] ?? "",
    tokenValue: (token) => tokens[token.name] ?? token.value,
    tweakDraft: (id) => input.tweaks.drafts[id],
    setTweak: (id, value) => {
      const tweak = input.tweaks.list.find((entry) => entry.id === id);
      if (!tweak) return;
      input.tweaks.set((prev) => ({ ...prev, [id]: value }));
      const wait = tweak.kind === "range" ? TWEAK_PREVIEW_DEBOUNCE_MS : 0;
      previews.send(`tweak:${id}`, { kind: "tweak", id, value }, wait);
    },
    setStyle: (name, value) => {
      if (!target) return;
      const next = { ...style, [name]: value };
      setStyleDraft(next);
      previewStyle(next);
    },
    setToken: (name, value) => {
      const next = { ...tokens, [name]: value };
      setTokenDraft(next);
      previewTokens(next);
    }
  };
}

/**
 * The element of an editing session has another selector (a reorder moved it): the session keeps its drafts
 * and only addresses the element by the new selector — the style preview is asked again under it.
 */
export function retargetEdit(input: {
  target: DesignEditTargetView | null;
  selector: string;
  style: Readonly<Record<string, string>>;
  previews: Pick<EditPreviews, "send">;
  setTarget: (target: DesignEditTargetView) => void;
}): void {
  const { target, selector, style } = input;
  if (!target || target.anchor.selector === selector) return;
  input.setTarget({ ...target, anchor: { ...target.anchor, selector } });
  if (Object.keys(style).length > 0) {
    input.previews.send("style", { kind: "style", selector, props: { ...style } });
  }
}
