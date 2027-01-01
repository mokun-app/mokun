/** The Background slot's tasks and its panel. */

import { useCallback, useMemo, type JSX } from "react";
import { RunLogPanel, type OtherChatTitle } from "../features/inspector/RunLogPanel.js";
import {
  useBackgroundTasks,
  type BackgroundTasks
} from "../features/inspector/use-background-tasks.js";
import { sessionHasShellWork } from "../application/inspector-slots.js";
import type { ShellNodesInput } from "./use-shell-nodes.js";

function useOtherChatTitle({ view, commands }: ShellNodesInput): OtherChatTitle {
  const open = view.focusedSessionId;
  const { sessions } = commands.sessions;
  return useCallback(
    (id) => (id === open ? null : (sessions.find((session) => session.id === id)?.title ?? null)),
    [open, sessions]
  );
}

/**
 * Only a visible inspector surface that can offer the slot polls: Code always, Chat once the
 * transcript ran shell work, and only once the runtime connection is ready.
 */
export function useInspectorBackground(input: ShellNodesInput): {
  background: BackgroundTasks;
  backgroundPanel: JSX.Element;
} {
  const { theme, view, surface } = input;
  const background = useBackgroundTasks(
    input.inspectorCommands.shellTaskApi,
    `${view.stream.workspaceRoot ?? ""}|${view.focusedSessionId ?? ""}`,
    view.connection === "ready" &&
      input.inspectorVisible &&
      (surface === "code" || sessionHasShellWork(view.stream.messages))
  );
  const otherChatTitle = useOtherChatTitle(input);
  const backgroundPanel = useMemo(
    () => <RunLogPanel mode={theme} background={background} otherChatTitle={otherChatTitle} />,
    [theme, background, otherChatTitle]
  );
  return { background, backgroundPanel };
}
