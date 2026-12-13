/**
 * "Save as flow" of a finished browser step card, driven from the card's "…" menu: a name dialog, the
 * save through the step host, a replace question when the name is taken, and what came of it. The dialogs
 * (`layer`) render outside the card, so a click in them never reaches the card's own.
 */

import { useState, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { TextField } from "../../ui/primitives/TextField.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { BrowserStepHost } from "./browser-step-host.js";

type Phase =
  | { kind: "idle" }
  | { kind: "naming" }
  | { kind: "saving" }
  | { kind: "replace"; name: string }
  | { kind: "saved"; name: string; steps: number }
  | { kind: "failed"; reason: string };

export interface BrowserStepSave {
  start: () => void;
  saved: { name: string; steps: number } | null;
  failure: string | null;
  layer: JSX.Element | null;
}

export function useBrowserStepSave(
  mode: ThemeMode,
  host: BrowserStepHost | null,
  stepIds: readonly string[]
): BrowserStepSave {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [name, setName] = useState("");
  const trimmed = name.trim();

  const save = async (target: string, replace: boolean): Promise<void> => {
    if (!host) return;
    setPhase({ kind: "saving" });
    const answer = await host.saveFlow(stepIds, target, replace);
    if (answer.kind === "saved")
      setPhase({ kind: "saved", name: answer.name, steps: answer.steps });
    else if (answer.kind === "exists") setPhase({ kind: "replace", name: target });
    else setPhase({ kind: "failed", reason: answer.reason });
  };
  const naming = phase.kind === "naming" || phase.kind === "saving";

  const layer = (
    <>
      {naming ? (
        <Dialog
          mode={mode}
          title={uiText("browser.stepCard.saveTitle")}
          subtitle={uiText("browser.stepCard.saveHint")}
          onClose={() => setPhase({ kind: "idle" })}
          dismissible={phase.kind === "naming"}
          width={420}
          footer={
            <>
              <Button mode={mode} variant="secondary" onClick={() => setPhase({ kind: "idle" })}>
                {uiText("browser.stepCard.saveCancel")}
              </Button>
              <Button
                mode={mode}
                variant="primary"
                disabled={!trimmed || phase.kind === "saving"}
                onClick={() => void save(trimmed, false)}
              >
                {uiText("browser.stepCard.saveConfirm")}
              </Button>
            </>
          }
        >
          <TextField
            mode={mode}
            fluid
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && trimmed && phase.kind === "naming") {
                void save(trimmed, false);
              }
            }}
            placeholder={uiText("browser.stepCard.saveName")}
            aria-label={uiText("browser.stepCard.saveName")}
          />
        </Dialog>
      ) : null}
      {phase.kind === "replace" ? (
        <AlertDialog
          mode={mode}
          title={uiText("browser.stepCard.replaceTitle", { name: phase.name })}
          message={uiText("browser.stepCard.replaceMessage")}
          onDismiss={() => setPhase({ kind: "idle" })}
          actions={[
            {
              label: uiText("browser.stepCard.saveCancel"),
              role: "cancel",
              onSelect: () => setPhase({ kind: "idle" })
            },
            {
              label: uiText("browser.stepCard.replace"),
              role: "default",
              onSelect: () => void save(phase.name, true)
            }
          ]}
        />
      ) : null}
    </>
  );

  return {
    start: () => setPhase({ kind: "naming" }),
    saved: phase.kind === "saved" ? { name: phase.name, steps: phase.steps } : null,
    failure: phase.kind === "failed" ? phase.reason : null,
    layer: naming || phase.kind === "replace" ? layer : null
  };
}
