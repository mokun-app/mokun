/**
 * Banner of a provider that does not answer: the address, what the runtime
 * heard back, and the hint that the earlier list stays usable. "Check again"
 * is the header's own action, shown here too because the banner is what the
 * composer's "Open provider" lands on. Renders nothing while it answers.
 */

import type { JSX } from "react";
import type { ProviderCatalogStatusRow } from "../../domain/provider-catalog-status.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { NoticeCard } from "../interactions/NoticeCard.js";

export interface ProviderUnreachableBannerProps {
  mode: ThemeMode;
  name: string;
  status: ProviderCatalogStatusRow | undefined;
  /** What a failed "Check again" reported, over the runtime's last error. */
  error: string | null;
  checking: boolean;
  /** How long ago the shown list was fetched ("2 hr. ago"), when there is one. */
  listAge: string | null;
  onCheck: () => void;
}

export function ProviderUnreachableBanner({
  mode,
  name,
  status,
  error,
  checking,
  listAge,
  onCheck
}: ProviderUnreachableBannerProps): JSX.Element | null {
  if (status?.state !== "unreachable") return null;
  const detail = error ?? status.lastError;
  return (
    <NoticeCard
      mode={mode}
      tone="warning"
      role="alert"
      margin="0"
      title={uiText("providerPane.banner.title", { name })}
      actions={
        <Button mode={mode} size="compact" disabled={checking} onClick={onCheck}>
          {uiText(checking ? "providers.banner.checking" : "providers.banner.checkAgain")}
        </Button>
      }
    >
      {detail ? <span style={{ display: "block" }}>{detail}</span> : null}
      <span style={{ display: "block" }}>
        {listAge
          ? uiText("providerPane.banner.hintWithList", { when: listAge })
          : uiText("providerPane.banner.hint")}
      </span>
    </NoticeCard>
  );
}
