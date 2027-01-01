/**
 * What the open project wants to start and waits for the user's decision: loaded on connect and
 * asked about in one dialog, by itself once per project and again through Review.
 * Matches Swift `ProjectTrustViewModel`.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { RuntimePort } from "../application/project-port.js";
import { isRecord } from "../domain/is-record.js";
import type { ProjectHookSource } from "../domain/project-hooks.js";
import {
  filterChoice,
  isEmptyChoice,
  NOTHING_FOUND,
  NOTHING_WAITS,
  readPendingMcpServer,
  readProjectExtras,
  type PendingMcpServer,
  type ProjectFound,
  type ProjectTrustChoice
} from "../domain/project-trust.js";
import { uiText } from "../i18n/ui-text.js";

export interface ProjectTrustQueue {
  /** What still awaits a decision. */
  waiting: ProjectTrustChoice;
  found: ProjectFound;
  /** The folder's name, for the dialog's title; null where the project has none of its own. */
  projectName: string | null;
  /** The dialog about it is open. */
  presented: boolean;
  busy: boolean;
  error: string | null;
  present: () => void;
  /** Starts these and closes the dialog; the rest keeps waiting. */
  start: (choice: ProjectTrustChoice) => Promise<void>;
  /** Blocks these; the dialog stays for the rest. */
  block: (choice: ProjectTrustChoice) => Promise<void>;
  /** Close the dialog without a decision: everything keeps waiting. */
  dismiss: () => void;
}

interface OpenProject {
  root: string;
  name: string | null;
}

async function readWaiting(
  port: RuntimePort
): Promise<{ waiting: ProjectTrustChoice; found: ProjectFound } | null> {
  const [servers, extras] = await Promise.all([
    port.executeRaw("getPendingMcpProjectServers", {}),
    port.executeRaw("getProjectExtras", undefined)
  ]);
  const pending =
    servers.kind === "ok" && isRecord(servers.result) ? servers.result.pending : undefined;
  if (!Array.isArray(pending)) return null;
  const { hooks, found } = readProjectExtras(extras.kind === "ok" ? extras.result : undefined);
  return {
    waiting: { servers: pending.flatMap((e) => readPendingMcpServer(e) ?? []), hooks },
    found
  };
}

interface DecisionCall {
  method: string;
  params: Record<string, unknown>;
  failed: string;
}

function serverCall(starts: boolean, { name, launchDigest }: PendingMcpServer): DecisionCall {
  return starts
    ? {
        method: "trustMcpProjectServer",
        // Trust echoes the digest the dialog showed (the runtime re-checks it).
        params: { name, launchDigest },
        failed: uiText("interactions.errors.trustMcp", { name })
      }
    : {
        method: "blockMcpProjectServer",
        params: { name },
        failed: uiText("interactions.errors.blockMcp", { name })
      };
}

/** Allowing switches the source's other hooks off; a blocked hook is switched off and not asked about again. */
function hookCalls(starts: boolean, { id, hash, hooks }: ProjectHookSource): DecisionCall[] {
  const hookIds = hooks.map((hook) => hook.id);
  if (starts) {
    const params = { sourceId: id, hash, hookIds };
    return [{ method: "trustHookSource", params, failed: uiText("app.errors.approveHooks") }];
  }
  return hookIds.map((hookId) => ({
    method: "switchProjectHook",
    params: { hookId, on: false },
    failed: uiText("app.errors.saveHooks")
  }));
}

/** The calls that put a decision into effect, one after another. */
const decisionsOf = (starts: boolean, { servers, hooks }: ProjectTrustChoice): DecisionCall[] => [
  ...servers.map((server) => serverCall(starts, server)),
  ...hooks.flatMap((source) => hookCalls(starts, source))
];

export function useProjectTrust(
  chatStore: RuntimePort,
  ready: boolean,
  /** Servers the runtime reports missing: a change means a repo server may now wait for consent. */
  missingServerNames: readonly string[],
  project: OpenProject
): ProjectTrustQueue {
  const [state, setState] = useState({ waiting: NOTHING_WAITS, found: NOTHING_FOUND });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The project whose question was shown: it is not asked again by itself. */
  const asked = useRef<string | null>(null);
  const root = useRef(project.root);
  root.current = project.root;

  const load = useCallback(async (): Promise<void> => {
    const from = root.current;
    const next = await readWaiting(chatStore);
    if (!next || root.current !== from) return;
    setState(next);
    if (isEmptyChoice(next.waiting) || asked.current === from) return;
    asked.current = from;
    setError(null);
    setOpen(true);
  }, [chatStore]);

  const missingKey = missingServerNames.join("\n");
  useEffect(() => {
    if (ready) void load();
  }, [ready, load, missingKey, project.root]);

  const decide = async (starts: boolean, choice: ProjectTrustChoice): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      for (const { method, params, failed } of decisionsOf(starts, choice)) {
        const outcome = await chatStore.command(method, params);
        if (outcome.kind === "refused") {
          setError(failed);
          return false;
        }
      }
      const names = new Set(choice.servers.map(({ name }) => name));
      const hooks = new Set(choice.hooks.flatMap((source) => source.hooks.map(({ id }) => id)));
      setState((prev) => ({
        ...prev,
        waiting: filterChoice(
          prev.waiting,
          ({ name }) => !names.has(name),
          ({ id }) => !hooks.has(id)
        )
      }));
      return true;
    } finally {
      await load();
      setBusy(false);
    }
  };

  return {
    ...state,
    projectName: project.name,
    presented: open && !isEmptyChoice(state.waiting),
    busy,
    error,
    present: () => {
      setError(null);
      setOpen(true);
    },
    start: async (choice) => {
      if (await decide(true, choice)) setOpen(false);
    },
    block: async (choice) => {
      await decide(false, choice);
    },
    dismiss: () => setOpen(false)
  };
}
