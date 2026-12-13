/**
 * "Add provider": a sheet with every way to connect another provider. Picking
 * one sets it up and closes the sheet; the pane then shows it, selected.
 */

import { useState, type JSX } from "react";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { SearchField } from "../../ui/primitives/TextField.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { useLocalServers } from "../onboarding/use-local-servers.js";
import { ProviderSetupSections, type SetupSectionsProps } from "./ProviderSetupSections.js";
import type { LocalServer } from "./local-servers.js";

export type SetupHandlers = Pick<
  SetupSectionsProps,
  "onConnectServer" | "onPickPlan" | "onAddCustom" | "onPickKeyProvider"
>;

export interface AddProviderSheetProps extends SetupHandlers {
  mode: ThemeMode;
  discover: () => Promise<LocalServer[]>;
  connected: ReadonlySet<string>;
  keyProviders: SetupSectionsProps["keyProviders"];
  plan: SetupSectionsProps["plan"];
  onClose: () => void;
}

export function AddProviderSheet({
  mode,
  discover,
  connected,
  keyProviders,
  plan,
  onClose,
  ...handlers
}: AddProviderSheetProps): JSX.Element {
  const local = useLocalServers(discover);
  const [query, setQuery] = useState("");
  return (
    <Dialog mode={mode} title={uiText("providerPane.list.add")} onClose={onClose} width={560}>
      <SearchField
        mode={mode}
        fluid
        aria-label={uiText("providerPane.list.searchProviders")}
        placeholder={uiText("providerPane.list.searchProviders")}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onClear={() => setQuery("")}
        style={{ marginBottom: 16 }}
      />
      <ProviderSetupSections
        mode={mode}
        query={query}
        servers={local.servers}
        connected={connected}
        keyProviders={keyProviders}
        plan={plan}
        compact={false}
        onShowAll={onClose}
        {...handlers}
      />
    </Dialog>
  );
}
