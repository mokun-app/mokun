/**
 * One-line wording for the editor's trigger chips. The runtime words a trigger
 * (`summary` of `listAgents`, `previewAgentTrigger` for one just edited); until
 * that answer is here the chip shows the raw trigger kind.
 */

import { useEffect, useMemo, useState } from "react";
import type { AgentEditorServices } from "../../app/use-agent-editor-services.js";
import { triggerLabel } from "../../domain/agent-triggers.js";
import type { AgentTrigger, AgentView } from "../../domain/agents.js";

const keyOf = (trigger: AgentTrigger): string => JSON.stringify(trigger);

/** The runtime's wording of a saved agent's triggers, by trigger. */
export function savedWording(original: AgentView | null): Map<string, string> {
  const words = new Map<string, string>();
  original?.triggers.forEach((trigger, index) => {
    const summary = original.triggerSummaries?.[index];
    if (summary) words.set(keyOf(trigger), summary);
  });
  return words;
}

export function useTriggerWording(
  triggers: readonly AgentTrigger[],
  original: AgentView | null,
  previewTrigger: AgentEditorServices["previewTrigger"]
): (trigger: AgentTrigger) => string {
  const saved = useMemo(() => savedWording(original), [original]);
  const [asked, setAsked] = useState<ReadonlyMap<string, string>>(new Map());
  const missing = triggers.filter(
    (trigger) =>
      trigger.kind !== "opaque" && !saved.has(keyOf(trigger)) && !asked.has(keyOf(trigger))
  );
  const missingKeys = missing.map(keyOf).join("\n");

  useEffect(() => {
    if (missing.length === 0) return undefined;
    let current = true;
    for (const trigger of missing) {
      void previewTrigger(trigger).then((preview) => {
        if (!current || !preview?.valid || !preview.summary) return;
        setAsked((prev) => new Map(prev).set(keyOf(trigger), preview.summary));
      });
    }
    return () => {
      current = false;
    };
    // `missing` follows `missingKeys`: the lookup restarts only when the set of unknown triggers changes.
  }, [missingKeys, previewTrigger]);

  return (trigger) =>
    saved.get(keyOf(trigger)) ?? asked.get(keyOf(trigger)) ?? triggerLabel(trigger);
}
