/**
 * The whole import flow in one component: onboarding's "bring" step and the
 * Settings dialog render the same thing. Each screen owns its own choices;
 * `use-import-flow.ts` owns where the user is.
 */

import type { JSX } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { ImportDeps } from "./import-deps.js";
import { ImportArchive } from "./ImportArchive.js";
import { ImportChooser } from "./ImportChooser.js";
import { ImportPaste } from "./ImportPaste.js";
import { ImportReview } from "./ImportReview.js";
import { useImportFlow, type ImportKept } from "./use-import-flow.js";

export function ImportFlow({
  mode,
  deps,
  onKept
}: {
  mode: ThemeMode;
  deps: ImportDeps;
  onKept: (kept: ImportKept) => void;
}): JSX.Element {
  const flow = useImportFlow(deps, onKept);
  const { preview } = flow;
  if (flow.screen === "paste") {
    return (
      <ImportPaste
        mode={mode}
        busy={flow.busy}
        error={flow.error}
        hasModel={flow.context?.model != null}
        onBack={flow.back}
        onOpen={deps.openUrl}
        onSort={(text, app) => void flow.submitPaste(text, app)}
      />
    );
  }
  if (flow.screen === "archive" && preview) {
    return (
      <ImportArchive
        mode={mode}
        preview={preview}
        context={flow.context}
        busy={flow.busy}
        error={flow.error}
        onBack={flow.back}
        onAddFile={deps.pick ? () => void flow.pick("files", true) : null}
        onContinue={(choice, chats) => void flow.continueArchive(choice, chats)}
      />
    );
  }
  if (flow.screen === "review" && preview) {
    return (
      <ImportReview
        mode={mode}
        preview={preview}
        archive={flow.archive}
        context={flow.context}
        busy={flow.busy}
        error={flow.error}
        onBack={flow.back}
        onKeep={(keep) => void flow.keep(keep.params, { profile: keep.profile, more: keep.more })}
      />
    );
  }
  return (
    <ImportChooser
      mode={mode}
      busy={flow.busy}
      error={flow.error}
      canPick={deps.pick !== null}
      drop={deps.drop}
      onPaste={flow.showPaste}
      onPick={(kind) => void flow.pick(kind, false)}
      onDrop={() => void flow.drop()}
      onOpenUrl={deps.openUrl}
    />
  );
}
