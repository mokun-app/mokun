/**
 * The desk pet's cups — one coffee icon per running sub-agent, left of the
 * pet with the newest nearest to it (max three, then "+N"). A cup that ends
 * shows a check or "!" for a moment, then fades out; timing is
 * `domain/sub-agent-cups.ts`. Clicking a cup opens the agent in the inspector.
 */

import type { JSX } from "react";
import { useEffect, useState } from "react";
import {
  INITIAL_SUB_AGENT_CUPS,
  nextSubAgentCupChangeAt,
  observeSubAgentCups,
  subAgentCupsView,
  type SubAgentCupSource
} from "../../domain/sub-agent-cups.js";
import type { SubAgentRun } from "../../domain/sub-agent-runs.js";
import { subAgentStepCountLabel } from "../../domain/sub-agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { paletteFor, iconSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { SubAgentIcon } from "./SubAgentIcon.js";
import { useSubAgentInspector } from "./sub-agent-inspector.js";

/** Pet-cup size of one agent icon. @provenance design */
const CUP_SIZE = 36;

function cupSources(runs: ReadonlyArray<SubAgentRun>): SubAgentCupSource[] {
  return runs.map((run) => ({
    agentId: run.agentId,
    name: run.name,
    icon: run.icon,
    status: run.model.status,
    activity: run.model.activityLine,
    steps: run.model.rail.length + run.model.omittedSteps,
    startedAt: run.model.startedAt
  }));
}

export function SubAgentCups({
  mode,
  runs
}: {
  mode: ThemeMode;
  runs: ReadonlyArray<SubAgentRun>;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const inspector = useSubAgentInspector();
  const [state, setState] = useState(INITIAL_SUB_AGENT_CUPS);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const at = Date.now();
    setState((current) => observeSubAgentCups(current, cupSources(runs), at));
    setNow(at);
  }, [runs]);

  // Wake up when a badge ends or a cup is gone.
  useEffect(() => {
    const at = nextSubAgentCupChangeAt(state, now);
    if (at === null) return;
    const id = window.setTimeout(
      () => {
        const wake = Date.now();
        setState((current) => observeSubAgentCups(current, [], wake));
        setNow(wake);
      },
      Math.max(0, at - Date.now()) + 16
    );
    return () => window.clearTimeout(id);
  }, [state, now]);

  const view = subAgentCupsView(state, now);
  if (view.visible.length === 0) return null;
  return (
    <div className="cx-pet-cups" role="group" aria-label={uiText("subAgents.cupsLabel")}>
      {view.overflow > 0 ? (
        <span
          className="cx-pet-cups-more"
          role="img"
          title={uiText("subAgents.cupOverflow", { n: view.overflow })}
          aria-label={uiText("subAgents.cupOverflow", { n: view.overflow })}
          style={{ color: palette.inkMuted }}
        >
          {`+${view.overflow}`}
        </span>
      ) : null}
      {view.visible.map((cup) => {
        const tip = [cup.name, cup.activity, subAgentStepCountLabel(cup.steps)]
          .filter((part): part is string => Boolean(part))
          .join(" · ");
        const failed = cup.outcome === "failed";
        return (
          <button
            key={cup.agentId}
            type="button"
            className="cx-pet-cup"
            data-phase={cup.phase}
            title={tip}
            aria-label={tip}
            onClick={() => inspector?.open(cup.agentId)}
          >
            <SubAgentIcon icon={cup.icon} size={CUP_SIZE} />
            {cup.outcome ? (
              <span
                className="cx-pet-cup-badge"
                data-outcome={cup.outcome}
                aria-hidden="true"
                style={{
                  color: palette.onAccent,
                  background: failed ? palette.danger : palette.success
                }}
              >
                {failed ? "!" : <PhosphorGlyph id="check" size={iconSizes.chevron} />}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
