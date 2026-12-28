/**
 * What the onboarding view needs from the app, built once by the host
 * (`app/OnboardingHost.tsx`) from the same action adapters Settings uses —
 * the view owns no IO of its own.
 */

import type { ActiveToolCatalogView } from "../../domain/active-tools.js";
import type { ImportDeps } from "../import/import-deps.js";
import type { McpActions } from "../mcp/mcp-model.js";
import type { ProviderActions } from "../providers/provider-actions.js";
import type { ProviderSetupPorts } from "../providers/provider-key-setup.js";
import type { PersonalizationActions } from "../personalization/use-personalization.js";

export interface OnboardingDeps {
  providers: ProviderActions;
  mcp: McpActions;
  settings: PersonalizationActions;
  setup: ProviderSetupPorts;
  /** The chat tools the user may switch off, grouped (`listChatToolCatalog`). */
  loadToolCatalog: () => Promise<ActiveToolCatalogView | { error: string }>;
  /** The bring step's ports: paste, the native picker, commit. */
  import: ImportDeps;
  /** Whether typing `mokun` in a terminal opens the terminal client on this computer. */
  terminalCommandInstalled: () => Promise<boolean>;
  /** Opens a documentation or key-page URL in the system browser. */
  openUrl: (url: string) => void;
}
