/**
 * Mokun at work on an element (`app/design-element-jobs.ts`): a small tag where the selection bar sits.
 * While the request or the chat turn is going it says what Mokun is changing, with a spinner and Cancel;
 * once the runtime wrote the page it reads "Changed by Mokun" with "View before" and "Undo" until the user
 * clicks on. A tag whose element has no box to stand on (another element is picked meanwhile) is listed
 * with the others at the foot of the drawn page.
 */

import type { CSSProperties, JSX } from "react";
import type { ElementJob } from "../../app/design-element-jobs.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { useElementSize } from "../../ui/primitives/use-element-width.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { selectBarStyle } from "./DesignSelectBar.js";
import {
  SELECT_BAR_GAP,
  selectBarPosition,
  type SelectBarPlacement
} from "./design-select-bar-position.js";

/**
 * The tag's size before it is measured (first paint, tests).
 * @provenance design
 */
const TAG_FALLBACK_SIZE = { width: 280, height: 36 };

export interface DesignElementTagActions {
  onCancel: (id: number) => void;
  onViewBefore: (runId: string) => void;
  onUndo: (runId: string) => void;
}

function TagBody(props: {
  mode: ThemeMode;
  job: ElementJob;
  actions: DesignElementTagActions;
}): JSX.Element {
  const { mode, job, actions } = props;
  const palette = paletteFor(mode);
  const text: CSSProperties = { ...sizeStyle("label"), color: palette.ink, whiteSpace: "nowrap" };
  if (job.phase === "changed" && job.runId !== undefined) {
    const { runId } = job;
    return (
      <>
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.accent }}>
          <PhosphorGlyph id="sparkle" size={iconSizes.caption} />
        </span>
        <span style={text}>{uiText("designRefine.job.changed")}</span>
        <Button
          mode={mode}
          size="compact"
          variant="ghost"
          onClick={() => actions.onViewBefore(runId)}
        >
          {uiText("designRefine.job.viewBefore")}
        </Button>
        <Button
          mode={mode}
          size="compact"
          variant="secondary"
          onClick={() => actions.onUndo(runId)}
        >
          {uiText("designRefine.history.undo")}
        </Button>
      </>
    );
  }
  return (
    <>
      <Spinner size="mini" />
      <span style={text}>{uiText("designRefine.job.working", { name: job.name })}</span>
      <Button mode={mode} size="compact" variant="ghost" onClick={() => actions.onCancel(job.id)}>
        {uiText("design.common.cancel")}
      </Button>
    </>
  );
}

/** The tag over its element: where the selection bar would sit (above, below when there is no room). */
export function DesignElementTag(props: {
  mode: ThemeMode;
  job: ElementJob;
  actions: DesignElementTagActions;
  placement: SelectBarPlacement;
}): JSX.Element {
  const [ref, measured] = useElementSize<HTMLDivElement>();
  const position = selectBarPosition({
    ...props.placement,
    bar: measured ?? TAG_FALLBACK_SIZE
  });
  return (
    <div
      ref={ref}
      role="status"
      data-job-phase={props.job.phase}
      className="cx-fade-in"
      style={selectBarStyle(props.mode, position)}
    >
      <TagBody mode={props.mode} job={props.job} actions={props.actions} />
    </div>
  );
}

/** The tags that have no box on the page: stacked at the foot of the drawn page, newest last. */
export function DesignElementTagDock(props: {
  mode: ThemeMode;
  jobs: readonly ElementJob[];
  actions: DesignElementTagActions;
  fitted: SelectBarPlacement["fitted"];
}): JSX.Element | null {
  if (props.jobs.length === 0) return null;
  const { fitted } = props;
  return (
    <div
      style={{
        position: "absolute",
        left: fitted.left + SELECT_BAR_GAP,
        top: fitted.top + fitted.height - SELECT_BAR_GAP,
        transform: "translateY(-100%)",
        display: "grid",
        gap: 4,
        justifyItems: "start"
      }}
    >
      {props.jobs.map((job) => (
        <div
          key={job.id}
          role="status"
          data-job-phase={job.phase}
          className="cx-fade-in"
          style={{ ...selectBarStyle(props.mode, { left: 0, top: 0 }), position: "static" }}
        >
          <TagBody mode={props.mode} job={job} actions={props.actions} />
        </div>
      ))}
    </div>
  );
}
