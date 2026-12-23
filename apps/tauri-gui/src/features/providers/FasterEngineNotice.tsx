/** Engines of other makers that are quicker on this computer's graphics card. */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { NoticeCard } from "../interactions/NoticeCard.js";
import type { LocalModels } from "../local-models/use-local-models.js";

export function FasterEngineNotice({
  mode,
  local
}: {
  mode: ThemeMode;
  local: LocalModels;
}): JSX.Element | null {
  const hint = local.library?.faster;
  if (!hint?.card) return null;
  return (
    <NoticeCard
      mode={mode}
      tone="info"
      role="status"
      glyph="lightning"
      margin="0"
      title={uiText("localModels.faster.title")}
      dismissLabel={uiText("localModels.faster.notNow")}
      onDismiss={() => local.hideEngines(hint.engines.map(({ id }) => id))}
    >
      {uiText("localModels.faster.detail", { card: hint.card })}
      {/* Below the text: beside it, two buttons leave a narrow window no room to read. */}
      <span style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "8px 0 4px" }}>
        {hint.engines.map(({ id, name, url }) => (
          <Button
            key={id}
            mode={mode}
            size="compact"
            onClick={() => void local.actions.openPage(url)}
          >
            {uiText("localModels.faster.about", { engine: name })}
          </Button>
        ))}
      </span>
    </NoticeCard>
  );
}
