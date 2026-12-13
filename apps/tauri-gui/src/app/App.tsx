/**
 * Root composition: `useAppModel` wires stores, commands and shell surfaces
 * in one hook order, `appView` draws the layout slots behind MainShell. Data
 * orchestration lives in `useAppCommands`; view-local UI state (theme,
 * dialogs, filters) in `useAppShellState`. The chat file catalog (runtime
 * `listChatFiles` + transcript refs) is `useInspectorCommands`; the
 * per-session Canvas is `useSessionCanvas`.
 *
 * Transport note: production traffic needs the native Rust bridge, which does
 * not exist yet. The default transport reports that honestly (disconnected
 * UI, disabled composer) instead of faking a backend. Tests inject
 * `FakeTransport`; the bridge replaces this default without touching views.
 */

import type { JSX } from "react";
import type { TransportAdapter } from "../infrastructure/runtime/runtime-client.js";
import type { WelcomeRecentSpace } from "../features/welcome/WelcomeRecentSpaceRow.js";
import { unavailableTransport } from "../infrastructure/runtime/unavailable-transport.js";
import { appView } from "./app-view.js";
import { LaunchScreen, useFirstConnectPending } from "../features/shell/LaunchScreen.js";
import { useAppModel, type AppWorkspaceProps } from "./use-app-model.js";

export { unavailableTransport };
export { AppRoot } from "./AppRoot.js";

export interface AppProps {
  transport?: TransportAdapter;
  workspaceRoot?: string;
  workspaceName?: string;
  workspaceGrantId?: string;
  /** Durable native workspace lease (recent-workspaces record id). */
  workspaceLeaseId?: string;
  /** Deterministic fixture input for visual parity captures. */
  welcomeRecentSpaces?: WelcomeRecentSpace[];
  welcomeGreeting?: string;
}

export function App(props: AppWorkspaceProps): JSX.Element {
  const model = useAppModel(props);
  const launching = useFirstConnectPending(model.view.connection);
  return launching ? (
    <LaunchScreen
      mode={model.ui.shell.theme}
      surface={model.ui.shell.surface}
      workspaceName={props.workspaceName}
    />
  ) : (
    appView(model, props)
  );
}
