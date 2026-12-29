/**
 * What is drawn over the Design preview's page: the selection bar over one picked element, the bar of
 * a collection, or the comment card in Comment mode.
 */

import { DesignSelectBar } from "../features/design/DesignSelectBar.js";
import { DesignSelectCard } from "../features/design/DesignSelectCard.js";
import { DesignCollectionBar } from "../features/design/DesignCollectionBar.js";
import {
  DesignElementTag,
  DesignElementTagDock,
  type DesignElementTagActions
} from "../features/design/DesignElementTag.js";
import type { DesignPreviewFrameProps } from "../features/design/DesignPreviewFrame.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { elementIsBusy, placeTags } from "./design-element-jobs.js";
import { pinFormFor, type DesignComments } from "./use-design-comments.js";
import type { DesignEdit } from "./use-design-edit.js";
import type { DesignFrame } from "./use-design-frame.js";
import type { DesignMotionMoments } from "./use-design-motion.js";
import type { DesignImageControls } from "./use-design-image-controls.js";
import type { DesignRefine } from "./use-design-refine.js";
import type { DesignVersions } from "./use-design-versions.js";
import type { DesignSelect } from "./use-design-select.js";

type Overlay = NonNullable<DesignPreviewFrameProps["overlay"]>;

/** What stands over the page for the pick: the bar of a collection, the comment card, the selection bar. */
function pickOverlay(input: Parameters<typeof designPageOverlay>[0]): Overlay | null {
  const { theme, select, comments, bar } = input;
  const busy = (selector: string): boolean => elementIsBusy(select.jobs, selector);
  if (select.collection) {
    const { count, selector } = select.collection;
    return ({ fitted }) => (
      <DesignCollectionBar
        mode={theme}
        count={count}
        quickEdit={select.quickEdit}
        cancel={select.done}
        hidden={busy(selector)}
        placement={{ fitted, ...(bar.live ?? {}) }}
      />
    );
  }
  const picked = select.selection;
  if (picked?.intent === "comment") {
    // Comment mode: the click opens the comment card on the element, not the selection bar.
    const anchor = picked.target.anchor;
    return ({ fitted, viewport }) => (
      <DesignSelectCard
        key={picked.id}
        mode={theme}
        selection={picked}
        placement={{
          rect: bar.live?.rect ?? anchor.rect,
          viewport: bar.live?.viewport ?? viewport,
          fitted
        }}
        comment={pinFormFor(comments, anchor, bar.moments)}
        onClose={select.done}
      />
    );
  }
  if (picked) {
    const anchor = picked.target.anchor;
    return ({ fitted, viewport }) => (
      <DesignSelectBar
        key={picked.id}
        mode={theme}
        placement={{
          rect: bar.live?.rect ?? anchor.rect,
          viewport: bar.live?.viewport ?? viewport,
          fitted
        }}
        selection={picked}
        edit={bar.edits}
        image={bar.image}
        comment={pinFormFor(comments, anchor, bar.moments)}
        quickEdit={select.quickEdit}
        unreachable={select.unreachable}
        hidden={busy(anchor.selector)}
        onClose={select.done}
      />
    );
  }
  return null;
}

/**
 * The tags of Mokun's jobs: the newest one of the outlined element stands on its box, where the
 * selection bar would sit; the others are listed at the foot of the page.
 */
function tagsOverlay(input: Parameters<typeof designPageOverlay>[0]): Overlay | null {
  const { theme, select, bar, tags } = input;
  if (select.jobs.length === 0) return null;
  const current =
    select.selection?.target.anchor.selector ?? select.collection?.selector ?? select.outlined;
  const { anchored, docked } = placeTags(select.jobs, current, bar.live !== null);
  return ({ fitted }) => (
    <>
      {anchored && bar.live ? (
        <DesignElementTag
          mode={theme}
          job={anchored}
          actions={tags}
          placement={{ ...bar.live, fitted }}
        />
      ) : null}
      <DesignElementTagDock mode={theme} jobs={docked} actions={tags} fitted={fitted} />
    </>
  );
}

/** The selection bar over one picked element, the bar of a collection, or the comment card; Mokun's tags over their elements. */
export function designPageOverlay(input: {
  theme: ThemeMode;
  select: DesignSelect;
  comments: DesignComments;
  bar: {
    edits: DesignEdit;
    moments: DesignMotionMoments;
    live: DesignFrame["selectionRect"];
    image: DesignImageControls;
  };
  tags: DesignElementTagActions;
}): Overlay | null {
  const pick = pickOverlay(input);
  const tagged = tagsOverlay(input);
  if (!pick || !tagged) return pick ?? tagged;
  return (geometry) => (
    <>
      {pick(geometry)}
      {tagged(geometry)}
    </>
  );
}

/**
 * The page overlay with what it needs from the preview's hooks: the picked image's controls and the
 * actions of Mokun's tags — Cancel, "View before" the run, Undo of that run.
 */
export function useDesignOverlay(input: {
  theme: ThemeMode;
  select: DesignSelect;
  comments: DesignComments;
  edits: DesignEdit;
  moments: DesignMotionMoments;
  live: DesignFrame["selectionRect"];
  refine: Pick<DesignRefine, "image" | "history">;
  versions: Pick<DesignVersions, "showRun">;
}): Overlay | null {
  const { select, edits, refine } = input;
  return designPageOverlay({
    theme: input.theme,
    select,
    comments: input.comments,
    bar: { edits, moments: input.moments, live: input.live, image: refine.image },
    tags: {
      onCancel: select.cancelJob,
      onViewBefore: input.versions.showRun,
      onUndo: (runId) => refine.history.run("undo", runId)
    }
  });
}
