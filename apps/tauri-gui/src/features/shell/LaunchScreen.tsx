/**
 * The window until this launch's first runtime connection is ready — Swift
 * `LaunchingView` (`RuntimeState.launching`), drawn in place of the shell.
 * A cold start can take most of a minute (the OS scans the runtime's files
 * after an install or a reboot); until it answers the shell would show an
 * empty chat and then a "still connecting" notice. Once connected, later
 * reconnects and switches keep the shell and its own notices. A first connect
 * that fails shows the shell, so the failure and its Retry are visible.
 */

import { useEffect, useState, type JSX } from "react";
import type { StoreConnectionStatus } from "../../application/chat-store-view.js";
import type { ClientSurface } from "../../application/design-shell.js";
import { isPendingConnection } from "../../application/derived/connection-notice.js";
import { useClientCapabilities } from "../../app/use-client-capabilities.js";
import { LaunchSkeleton } from "../../ui/primitives/LaunchSkeleton.js";
import { groundBackdrop, type ThemeMode } from "../../ui/theme/tokens.js";
import { SHELL_METRICS } from "../../application/derived/shell-layout.js";
import { uiText } from "../../i18n/ui-text.js";
import { StandaloneWindowChrome } from "./StandaloneWindowChrome.js";

/** True from the start of a launch until its first connection is ready, while it is still on its way. */
export function useFirstConnectPending(connection: StoreConnectionStatus | undefined): boolean {
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    if (connection === "ready") setArrived(true);
  }, [connection]);
  return !arrived && connection !== "ready" && isPendingConnection(connection);
}

export function launchCopy(
  surface: ClientSurface,
  workspaceName: string | undefined
): { title: string; detail: string } {
  if (surface === "code") {
    return {
      title: uiText("app.domain.connection.opening", {
        name: workspaceName ?? uiText("app.launch.chat")
      }),
      detail: uiText("app.launch.codeDetail")
    };
  }
  if (surface === "design") {
    return { title: uiText("app.launch.design"), detail: uiText("app.launch.designDetail") };
  }
  return { title: uiText("app.launch.chat"), detail: uiText("app.launch.chatDetail") };
}

export function LaunchScreen(props: {
  mode: ThemeMode;
  surface: ClientSurface;
  workspaceName?: string | undefined;
}): JSX.Element {
  const platform = useClientCapabilities().platform;
  const copy = launchCopy(props.surface, props.workspaceName);
  return (
    <div
      style={{
        height: "100vh",
        boxSizing: "border-box",
        paddingTop: SHELL_METRICS.titlebarHeight,
        ...groundBackdrop(props.mode)
      }}
    >
      <StandaloneWindowChrome mode={props.mode} platform={platform} />
      <LaunchSkeleton mode={props.mode} title={copy.title} detail={copy.detail} />
    </div>
  );
}
