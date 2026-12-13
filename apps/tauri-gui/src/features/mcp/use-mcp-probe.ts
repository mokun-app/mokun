/**
 * "Test connection" state for the add panel (Swift `MCPViewModel.testConnection`):
 * one in-flight probe, newest result wins, cleared when the panel closes.
 */
import { useCallback, useRef, useState } from "react";

import type { McpActions, McpProbeSummary } from "./mcp-model.js";
import { uiText } from "../../i18n/ui-text.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";

export interface McpProbeState {
  summary: McpProbeSummary | null;
  testing: boolean;
  error: string | null;
  /** Undefined when the runtime port has no probe (older hosts, test doubles). */
  test: ((json: string) => void) | undefined;
  clear: () => void;
}

export function useMcpProbe(actions: Pick<McpActions, "probe">): McpProbeState {
  const [summary, setSummary] = useState<McpProbeSummary | null>(null);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const probe = actions.probe;

  const clear = useCallback(() => {
    generation.current += 1;
    setSummary(null);
    setTesting(false);
    setError(null);
  }, []);

  const test = useCallback(
    (json: string) => {
      if (!probe) return;
      const current = ++generation.current;
      setTesting(true);
      setSummary(null);
      setError(null);
      void probe(json)
        .then((result) => {
          if (generation.current === current) setSummary(result);
        })
        .catch((reason: unknown) => {
          if (generation.current !== current) return;
          setError(unknownErrorMessage(reason, uiText("mcp.probe.failed")));
        })
        .finally(() => {
          if (generation.current === current) setTesting(false);
        });
    },
    [probe]
  );

  return { summary, testing, error, test: probe ? test : undefined, clear };
}
