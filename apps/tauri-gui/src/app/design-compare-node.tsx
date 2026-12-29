/**
 * The compare view over the open design's preview (`use-design-variants.ts`):
 * both frames, "Continue with this one", and "Combine these two" through the
 * preview's own confirmation and request. While it is up it replaces the
 * preview bar and the path, so no mode or verb acts on the covered page.
 */

import { useState, type JSX, type ReactNode } from "react";
import { designPageId, type DesignPreviewPage } from "../domain/design-catalog.js";
import type { DesignDevice, DesignZoom } from "../domain/design-zoom.js";
import {
  DesignCompareView,
  type DesignCompareColumn
} from "../features/design/DesignCompareView.js";
import { createCompareSync } from "../features/design/design-compare-sync.js";
import { designPageName } from "../features/design/design-preview-menus.js";
import { uiText } from "../i18n/ui-text.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { useBlendConfirm } from "./use-design-blend-confirm.js";
import {
  useDesignCompareFrame,
  type DesignCompareFrame,
  type DesignComparePage,
  type DesignCompareFrameInput
} from "./use-design-compare-frame.js";
import type { DesignFramePort } from "./use-design-frame.js";
import type { DesignPreviewActions } from "./use-design-preview-actions.js";
import type { DesignPreviews } from "./use-design-previews.js";
import type { DesignVariants } from "./use-design-variants.js";

export interface DesignCompareInput {
  theme: ThemeMode;
  previews: Pick<DesignPreviews, "pageById" | "selectPage" | "followNewest">;
  variants: Pick<DesignVariants, "pair" | "close">;
  port: DesignFramePort | undefined;
  connectionId: string | null;
  device: DesignDevice;
  zoom: DesignZoom;
  onZoomKey: DesignCompareFrameInput["onZoomKey"];
  actions: Pick<DesignPreviewActions, "request">;
  working: boolean;
}

function DesignCompare(
  props: DesignCompareInput & { base: DesignComparePage; other: DesignPreviewPage }
): JSX.Element {
  const { base, other, variants } = props;
  const [sync] = useState(createCompareSync);
  const shared = {
    port: props.port,
    connectionId: props.connectionId,
    sync,
    onEscape: variants.close,
    onZoomKey: props.onZoomKey
  };
  const a = useDesignCompareFrame({ ...shared, side: "a", page: base });
  const b = useDesignCompareFrame({ ...shared, side: "b", page: other });
  const nameOf = (page: DesignComparePage): string =>
    page.title ?? designPageName({ ref: page.ref });
  const blend = useBlendConfirm({
    theme: props.theme,
    selected: { ref: base.ref, title: nameOf(base) },
    shownTarget: { sessionId: base.sessionId, ref: base.ref },
    previews: props.previews,
    actions: {
      request: (...args) => {
        props.actions.request(...args);
        variants.close();
      }
    }
  });
  const column = (
    page: DesignComparePage,
    { src, error, reload, onAgentMessage, onPoster }: DesignCompareFrame,
    onContinue: () => void
  ): DesignCompareColumn => ({
    name: nameOf(page),
    frame: { src, onAgentMessage, onPoster },
    error,
    onReload: reload,
    onContinue
  });
  return (
    <>
      <DesignCompareView
        mode={props.theme}
        device={props.device}
        zoom={props.zoom}
        a={column(base, a, variants.close)}
        b={column(other, b, () => {
          props.previews.selectPage(designPageId(other));
          variants.close();
        })}
        combineWaits={props.working ? uiText("design.menus.versionWaits") : null}
        onCombine={() => blend.choose(designPageId(other))}
        onClose={variants.close}
      />
      {blend.dialog}
    </>
  );
}

/** The preview as it is, or covered by the compare view while a pair is open. */
export function withCompare<
  T extends {
    previewBar: JSX.Element | null;
    pane: { status: ReactNode; path: unknown; onEscape: () => boolean };
  }
>(preview: T, input: DesignCompareInput): T {
  const { pair, close } = input.variants;
  const other = pair ? input.previews.pageById(pair.otherId) : undefined;
  if (!pair || !other) return preview;
  return {
    ...preview,
    previewBar: null,
    pane: {
      ...preview.pane,
      path: null,
      status: (
        <>
          <DesignCompare
            key={`${designPageId(pair.base)}|${pair.otherId}`}
            {...input}
            base={pair.base}
            other={other}
          />
          {preview.pane.status}
        </>
      ),
      onEscape: () => {
        close();
        return true;
      }
    }
  };
}
