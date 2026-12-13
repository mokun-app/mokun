/**
 * A sub-agent's coffee icon: full-colour art served from `public/`, so it is
 * never tinted. `muted` dims it for a run that was stopped.
 */

import type { JSX } from "react";
import { subAgentIconUrl } from "../../domain/sub-agents.js";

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
