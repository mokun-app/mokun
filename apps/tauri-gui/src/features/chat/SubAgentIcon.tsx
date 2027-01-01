/**
 * A sub-agent's coffee icon: full-colour art served from `public/`, so it is
 * never tinted. `muted` dims it for a run that was stopped.
 */

import type { JSX } from "react";
import { subAgentTypeLabel } from "../../domain/sub-agent-runs.js";
import {
  SUB_AGENT_TYPE_PRESENTATION,
  subAgentIconUrl,
  type SubAgentRowModel
} from "../../domain/sub-agents.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { iconSizes } from "../../ui/theme/tokens.js";

export function SubAgentIcon({
  icon,
  size,
  muted = false
}: {
  icon: string | undefined;
  size: number;
  muted?: boolean;
}): JSX.Element {
  return (
    <img
      src={subAgentIconUrl(icon)}
      alt=""
      aria-hidden="true"
      draggable={false}
      width={size}
      height={size}
      data-role="sub-agent-icon"
      style={{ flexShrink: 0, display: "block", opacity: muted ? 0.5 : 1 }}
    />
  );
}

/** The agent's type before the run's facts; nothing when the runtime does not know it. */
export function SubAgentTypeFact({ model }: { model: SubAgentRowModel }): JSX.Element | null {
  const type = model.agentType;
  if (!type) return null;
  return (
    <>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
        <PhosphorGlyph id={SUB_AGENT_TYPE_PRESENTATION[type].glyph} size={iconSizes.inline} />
        {subAgentTypeLabel(model)}
      </span>
      <span aria-hidden="true">·</span>
    </>
  );
}
