/**
 * The open bundle of the connectors page (Swift `McpBundleInstallModel`):
 * pick → preview → answer the questions → install. `element` is the card
 * while a bundle is open.
 */

import type { JSX } from "react";
import { useState } from "react";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { McpBundlePanel } from "./McpBundlePanel.js";
import {
  seedAnswers,
  userConfigOf,
  type McpBundleActions,
  type McpBundleAnswer,
  type McpBundleAnswers,
  type McpBundlePreview
} from "./mcp-bundle-model.js";

interface OpenBundle {
  token: string;
  preview: McpBundlePreview;
  answers: McpBundleAnswers;
}

export interface McpBundleSession {
  /** The add panel's "Open .mcpb…" props; empty without bundle actions. */
  trigger: { onOpenBundle?: () => void; openingBundle?: boolean };
  /** Opens the picker; the card shows once a bundle was read. */
  pick: () => void;
  picking: boolean;
  /** A picker or preview failure, to show beside the trigger. */
  pickError: string | null;
  open: boolean;
  element: JSX.Element | null;
}

export function useMcpBundle(
  mode: ThemeMode,
  actions: McpBundleActions | null | undefined,
  defaultGlobal: boolean,
  setAddOpen: (open: boolean) => void,
  onInstalled: () => void
): McpBundleSession {
  const [bundle, setBundle] = useState<OpenBundle | null>(null);
  const [global, setGlobal] = useState(defaultGlobal);
  const [picking, setPicking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);

  const pick = (): void => {
    if (!actions || picking) return;
    setPicking(true);
    setPickError(null);
    void actions
      .pick()
      .then((picked) => {
        if (!picked) return;
        setError(null);
        setBundle({ ...picked, answers: seedAnswers(picked.preview.userConfig) });
      })
      .catch((err: unknown) =>
        setPickError(unknownErrorMessage(err, uiText("mcpBundle.previewFailed")))
      )
      .finally(() => setPicking(false));
  };

  const install = (): void => {
    if (!actions || !bundle) return;
    setInstalling(true);
    setError(null);
    void actions
      .install({
        token: bundle.token,
        digest: bundle.preview.digest,
        userConfig: userConfigOf(bundle.preview.userConfig, bundle.answers),
        scope: global ? "global" : "project"
      })
      .then((outcome) => {
        if (outcome.success) {
          setBundle(null);
          setAddOpen(false);
          onInstalled();
        } else setError(outcome.error ?? uiText("mcpBundle.installFailed"));
      })
      .catch((err: unknown) =>
        setError(unknownErrorMessage(err, uiText("mcpBundle.installFailed")))
      )
      .finally(() => setInstalling(false));
  };

  const setAnswer = (key: string, answer: McpBundleAnswer): void =>
    setBundle((current) =>
      current ? { ...current, answers: { ...current.answers, [key]: answer } } : current
    );

  return {
    trigger: actions ? { onOpenBundle: pick, openingBundle: picking } : {},
    pick,
    picking,
    pickError,
    open: bundle !== null,
    element: bundle ? (
      <McpBundlePanel
        mode={mode}
        preview={bundle.preview}
        answers={bundle.answers}
        global={global}
        installing={installing}
        error={error}
        onAnswer={setAnswer}
        onGlobalChange={setGlobal}
        onInstall={install}
        onClose={() => setBundle(null)}
      />
    ) : null
  };
}
