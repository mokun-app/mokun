/** Step 4: the apps Mokun can use, and which large tools it loads up front. */

import type { JSX } from "react";
import { ScrollArea } from "../../ui/primitives/ScrollArea.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { AppsSection } from "./AppsSection.js";
import { LargeToolsSection } from "./LargeToolsSection.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import { StepHeading } from "./StepHeading.js";
import type { LargeTools } from "./use-large-tools.js";

export function ConnectStep({
  mode,
  deps,
  tools,
  onConnected
}: {
  mode: ThemeMode;
  deps: OnboardingDeps;
  tools: LargeTools;
  onConnected: (titles: string[]) => void;
}): JSX.Element {
  return (
    <>
      <StepHeading
        mode={mode}
        title={uiText("onboarding.connect.title")}
        subtitle={uiText("onboarding.connect.subtitle")}
      />
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "grid",
          gridTemplateColumns: "minmax(0, 1.55fr) minmax(0, 1fr)",
          gridTemplateRows: "minmax(0, 1fr)",
          gap: 20
        }}
      >
        <AppsSection mode={mode} deps={deps} onConnected={onConnected} />
        <ScrollArea>
          <LargeToolsSection mode={mode} tools={tools} />
        </ScrollArea>
      </div>
    </>
  );
}
