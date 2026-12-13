/**
 * The Design tab's pick as the chat's context without a step: while an element (or a collection) is
 * picked in Edit mode the composer of the page's chat shows it as a reference chip. The chip is
 * provisional (`application/attachment-controller.ts`): nothing reaches the runtime until a message is
 * sent, and then the pick is admitted exactly as "Add to message" admitted it. The facts stay the page
 * agent's and untrusted until the runtime has read them.
 */

import { useEffect, useRef } from "react";
import type { ProvisionalReference } from "../application/attachment-controller.js";
import type { ChatStore } from "../application/chat-store.js";
import type { AttachmentReferenceView } from "../domain/attachment-reference.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";
import { pickedElementName } from "../domain/picked-element-name.js";
import { admitSelection } from "./design-select-requests.js";
import type { DesignMode, DesignPicked } from "./use-design-select.js";
import type { DesignViewReader } from "./use-design-view.js";

type Page = { sessionId: string; ref: string };

/** The chip's face: the primary element's tag and name, and how many more a collection holds. */
export function pickReferenceView(chosen: DesignPicked, page: Page): AttachmentReferenceView {
  const facts = isRecord(chosen.element) ? chosen.element : {};
  const tag = typeof facts.tag === "string" && facts.tag ? facts.tag : "element";
  const more = chosen.elements.length - 1;
  const name = pickedElementName(chosen.element);
  return {
    kind: "browser_element",
    url: page.ref,
    tag,
    selector: chosen.target.anchor.selector,
    name: more > 0 ? `${name} +${more}` : name
  };
}

export function useDesignPickReference(input: {
  setProvisional?: ((entry: ProvisionalReference | null) => void) | undefined;
  chatStore: ChatStore;
  page: Page | null;
  readView?: DesignViewReader | undefined;
  mode: DesignMode;
  selection: (DesignPicked & { id: number; intent?: unknown }) | null;
  collected: (DesignPicked & { id: number }) | null;
}): void {
  const { setProvisional, mode, selection, collected } = input;
  const chosen = selection ?? collected;
  // Edit mode only: a comment pick has its card.
  const edit = chosen !== null && mode === "edit" && selection?.intent === undefined;
  const key = edit && input.page ? `${selection ? "pick" : "collection"}-${chosen.id}` : null;
  const latest = useRef({ ...input, chosen });
  latest.current = { ...input, chosen };
  useEffect(() => {
    if (!setProvisional) return;
    const { chosen: now, page } = latest.current;
    if (key === null || !now || !page) return setProvisional(null);
    setProvisional({
      key,
      reference: pickReferenceView(now, page),
      admit: () => {
        const at = latest.current;
        if (!at.chosen || !at.page) {
          return Promise.reject(new Error(uiText("app.domain.attachments.expired")));
        }
        return admitSelection(at.chatStore, at.page, at.chosen, at.readView?.());
      }
    });
  }, [setProvisional, key]);
  useEffect(() => () => setProvisional?.(null), [setProvisional]);
}
