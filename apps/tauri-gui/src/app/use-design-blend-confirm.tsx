/**
 * "Combine with…" of the page field's menu (Mac `DesignPreviewBar`): a row only chooses a page; the
 * run starts from the confirmation. A choice made for a page the preview has left is dropped.
 */

import { useState, type JSX } from "react";
import { designPageId, type DesignPreviewPage } from "../domain/design-catalog.js";
import { designPageName } from "../features/design/design-preview-menus.js";
import { uiText } from "../i18n/ui-text.js";
import { AlertDialog } from "../ui/primitives/AlertDialog.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { DesignPageTarget, DesignPreviewActions } from "./use-design-preview-actions.js";
import type { DesignPreviews } from "./use-design-previews.js";

export interface BlendConfirmInput {
  theme: ThemeMode;
  /** The shown page, for its name. */
  selected: Pick<DesignPreviewPage, "ref" | "title"> | null;
  shownTarget: DesignPageTarget | null;
  previews: Pick<DesignPreviews, "pageById" | "followNewest">;
  actions: Pick<DesignPreviewActions, "request">;
}

/** The two pages of a combination waiting for the person's yes. */
interface BlendChoice {
  shown: DesignPageTarget;
  other: DesignPreviewPage;
}

export function useBlendConfirm(input: BlendConfirmInput): {
  choose: (pageId: string) => void;
  dialog: JSX.Element | null;
} {
  const [choice, setChoice] = useState<BlendChoice | null>(null);
  const { previews, shownTarget, actions, selected } = input;
  const choose = (pageId: string): void => {
    const other = previews.pageById(pageId);
    if (shownTarget && other) setChoice({ shown: shownTarget, other });
  };
  const stands =
    choice !== null &&
    shownTarget !== null &&
    designPageId(choice.shown) === designPageId(shownTarget);
  if (!stands || !selected) return { choose, dialog: null };
  const close = (): void => setChoice(null);
  const combine = (): void => {
    close();
    actions.request("blend", choice.shown, {
      sessionId: choice.other.sessionId,
      ref: choice.other.ref
    });
    // The new variant is the newest page: follow it as it arrives. After the request, which is
    // dropped if the shown page changes before it starts.
    previews.followNewest();
  };
  return {
    choose,
    dialog: (
      <AlertDialog
        mode={input.theme}
        title={uiText("design.menus.combine.title")}
        message={uiText("design.menus.combine.message", {
          a: designPageName(selected),
          b: designPageName(choice.other)
        })}
        actions={[
          { label: uiText("design.bar.cancel"), role: "cancel", onSelect: close },
          { label: uiText("design.menus.combine.confirm"), onSelect: combine }
        ]}
        onDismiss={close}
      />
    )
  };
}
