/**
 * The Mokun job on the shown page (improve) as a suggestion chip above the
 * design chat's field —
 * the same actions and waiting rules as the Canvas's menu (`designJobs`).
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import type { DesignJob } from "./design-preview-menus.js";

export function DesignJobChips(props: {
  mode: ThemeMode;
  jobs: readonly DesignJob[];
  /** Why the jobs wait (an earlier version is shown); shown as each waiting chip's tooltip. */
  blocked?: string | null | undefined;
}): JSX.Element | null {
  if (props.jobs.length === 0) return null;
  const palette = paletteFor(props.mode);
  return (
    <div
      role="group"
      aria-label={uiText("design.menus.jobsLabel")}
      style={{ display: "grid", gap: 6, paddingBottom: 8 }}
    >
      <span style={{ ...sizeStyle("sectionLabel", "semibold"), color: palette.inkMuted }}>
        {uiText("design.menus.jobsLabel")}
      </span>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {props.jobs.map((job) => (
          <Chip
            key={job.id}
            mode={props.mode}
            glyph={job.glyph}
            disabled={job.disabled}
            title={job.disabled && props.blocked ? props.blocked : job.label}
            onClick={job.run}
          >
            {job.label}
          </Chip>
        ))}
      </div>
    </div>
  );
}
