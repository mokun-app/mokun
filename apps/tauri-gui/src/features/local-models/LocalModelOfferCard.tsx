/**
 * The card that brings a model to someone who has none: the suggestion for
 * this computer, its download, the finished model. The onboarding's model step
 * and the empty Mokun page of Settings › Providers show it.
 */

import { useRef, useState, type JSX } from "react";
import type { LocalSuggestionRow } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ProviderIcon } from "../../ui/icons/ProviderIcon.js";
import { Button } from "../../ui/primitives/Button.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import {
  elevation,
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  tileSizes,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { StatusChip } from "../onboarding/OnboardingRow.js";
import { SettingsAccentLink } from "../settings/settings-controls.js";
import { FindModelsDialog } from "./FindModelsDialog.js";
import { LOCAL_ENGINE_PROVIDER } from "./local-model-actions.js";
import { lacksSpace, type LocalModelOffer } from "./local-model-offer.js";
import { LocalDownloadControls } from "./LocalDownloadControls.js";
import { placeText, targetFolder } from "./local-model-text.js";
import { DownloadProgress, StateDot } from "./LocalModelParts.js";
import { LocalModelReasons } from "./LocalModelReasons.js";
import {
  offerEyebrow,
  offerLine,
  offerNote,
  offerTitle,
  type OfferPlace
} from "./offer-card-words.js";
import type { LocalModels } from "./use-local-models.js";

export interface OfferCardProps {
  mode: ThemeMode;
  local: LocalModels;
  place: OfferPlace;
  onUse: (id: string) => void;
}

function Cup({ mode }: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      aria-hidden="true"
      style={{
        width: 52,
        height: 52,
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radii.cluster,
        background: withAlpha(palette.accent, 0.12)
      }}
    >
      <ProviderIcon
        id={LOCAL_ENGINE_PROVIDER}
        size={tileSizes.lg}
        isActive
        accent={palette.accent}
        muted={palette.inkMuted}
      />
    </span>
  );
}

/** The one thing to do in this state. */
function OfferAction({
  mode,
  local,
  offer,
  onUse,
  onFind
}: Omit<OfferCardProps, "place"> & { offer: LocalModelOffer; onFind: () => void }): JSX.Element {
  switch (offer.kind) {
    case "looking":
      return <Spinner size="small" />;
    case "unreachable":
      return (
        <Button mode={mode} size="large" onClick={local.prepare}>
          {uiText("localModels.tryAgain")}
        </Button>
      );
    case "none":
      return (
        <Button mode={mode} size="large" onClick={onFind}>
          {uiText("localModels.offer.smallModels")}
        </Button>
      );
    case "suggested": {
      const { suggestion } = offer;
      return lacksSpace(suggestion, local.library) ? (
        <Button
          mode={mode}
          variant="primary"
          size="large"
          onClick={() => void local.chooseFolder("downloads")}
        >
          {uiText("localModels.offer.chooseDrive")}
        </Button>
      ) : (
        <Button
          mode={mode}
          variant="primary"
          size="large"
          disabled={local.busyId !== null}
          onClick={() => void local.download(suggestion.repo, suggestion.version)}
        >
          {uiText("localModels.download.start")}
        </Button>
      );
    }
    case "downloading":
      return <LocalDownloadControls mode={mode} download={offer.download} local={local} />;
    case "installed":
      return offer.inUse ? (
        <StatusChip mode={mode} label={uiText("onboarding.model.inUse")} />
      ) : (
        <Button
          mode={mode}
          variant="primary"
          size="large"
          disabled={local.busyId !== null}
          onClick={() => onUse(offer.model.id)}
        >
          {uiText("localModels.use")}
        </Button>
      );
  }
}

/** Where the download will go, to be settled before it starts. */
function TargetFolder({
  mode,
  local
}: {
  mode: ThemeMode;
  local: LocalModels;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  if (!local.library) return null;
  const folder = targetFolder(local.library);
  return (
    <span
      role="group"
      aria-label={uiText("localModels.folders.one")}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        whiteSpace: "nowrap",
        ...sizeStyle("bodySmall"),
        color: palette.inkSecondary
      }}
    >
      <PhosphorGlyph id="folder" size={iconSizes.toolbar} />
      <span title={folder.path}>{placeText(folder)}</span>
      <SettingsAccentLink
        mode={mode}
        label={uiText("localModels.page.change")}
        onClick={() => void local.chooseFolder("downloads")}
      />
    </span>
  );
}

/** "Why this one?" and the ways to another model. */
function SuggestionLinks({
  mode,
  local,
  place,
  suggestion,
  onFind
}: Omit<OfferCardProps, "onUse"> & {
  suggestion: LocalSuggestionRow;
  onFind: () => void;
}): JSX.Element {
  const [explains, setExplains] = useState(false);
  const why = useRef<HTMLSpanElement>(null);
  const hasSmaller =
    local.status?.suggestions?.phase === "ready" && local.status.suggestions.smaller;
  return (
    <>
      <span ref={why} style={{ position: "relative", display: "inline-flex" }}>
        <SettingsAccentLink
          mode={mode}
          label={uiText("localModels.offer.why")}
          onClick={() => setExplains((open) => !open)}
        />
        {explains ? (
          <LocalModelReasons
            mode={mode}
            suggestion={suggestion}
            smaller={local.prefersSmaller}
            library={local.library}
            anchorRef={why}
            onClose={() => setExplains(false)}
          />
        ) : null}
      </span>
      {hasSmaller ? (
        <SettingsAccentLink
          mode={mode}
          label={uiText(
            local.prefersSmaller ? "localModels.offer.recommended" : "localModels.offer.smaller"
          )}
          onClick={() => local.setPrefersSmaller(!local.prefersSmaller)}
        />
      ) : null}
      {place === "onboarding" ? (
        <SettingsAccentLink
          mode={mode}
          label={uiText("localModels.offer.allModels")}
          onClick={onFind}
        />
      ) : null}
    </>
  );
}

function OfferWords({
  mode,
  local,
  place,
  offer
}: Omit<OfferCardProps, "onUse"> & { offer: LocalModelOffer }): JSX.Element {
  const palette = paletteFor(mode);
  const eyebrow = offerEyebrow(offer, local.prefersSmaller);
  const line = offer.kind === "downloading" ? null : offerLine(offer, place, local.library);
  return (
    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
      {eyebrow ? (
        <span style={{ ...sizeStyle("caption", "semibold"), color: palette.accent }}>
          {eyebrow}
        </span>
      ) : null}
      <span
        style={{
          ...sizeStyle("sectionTitle", "semibold"),
          color: palette.ink,
          overflowWrap: "anywhere"
        }}
      >
        {offerTitle(offer)}
      </span>
      {offer.kind === "downloading" ? (
        <DownloadProgress mode={mode} download={offer.download} />
      ) : null}
      {line ? (
        <span
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            ...sizeStyle("bodySmall"),
            color: palette.inkSecondary
          }}
        >
          {line.warns ? <StateDot mode={mode} tone="warning" /> : null}
          {line.text}
        </span>
      ) : null}
    </div>
  );
}

/** Below the hairline: where the download goes or a note, and the ways to another model. */
function OfferFoot({
  mode,
  local,
  place,
  offer,
  onFind
}: Omit<OfferCardProps, "onUse"> & {
  offer: LocalModelOffer;
  onFind: () => void;
}): JSX.Element | null {
  const note = offerNote(offer, place, local.library);
  const suggestion = offer.kind === "suggested" ? offer.suggestion : null;
  if (!note && !suggestion) return null;
  // Settings lists the folders below the card, and a drive without enough space is named above.
  const asksWhere =
    place === "onboarding" && suggestion !== null && !lacksSpace(suggestion, local.library);
  return (
    <>
      <Divider mode={mode} strength="section" style={{ margin: "0 24px" }} />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "6px 16px",
          padding: "10px 24px"
        }}
      >
        <span
          style={{
            flex: 1,
            minWidth: asksWhere ? undefined : 0,
            ...sizeStyle("caption"),
            color: paletteFor(mode).inkMuted
          }}
        >
          {asksWhere ? <TargetFolder mode={mode} local={local} /> : note}
        </span>
        {suggestion ? (
          <span style={{ display: "flex", gap: 16 }}>
            <SuggestionLinks
              mode={mode}
              local={local}
              place={place}
              suggestion={suggestion}
              onFind={onFind}
            />
          </span>
        ) : null}
      </div>
    </>
  );
}

/** Nothing until there is an offer. */
export function LocalModelOfferCard({
  mode,
  local,
  place,
  onUse
}: OfferCardProps): JSX.Element | null {
  const palette = paletteFor(mode);
  const [finds, setFinds] = useState(false);
  const { offer } = local;
  if (!offer) return null;
  const find = (): void => setFinds(true);
  return (
    <section
      aria-label={offerTitle(offer)}
      style={{
        display: "flex",
        flexDirection: "column",
        borderRadius: radii.emptyCard,
        background: palette.panelBackground,
        boxShadow: `0 0 0 1.5px ${withAlpha(palette.accent, 0.45)}, ${elevation("raised")}`
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "16px 24px" }}>
        {place === "onboarding" ? <Cup mode={mode} /> : null}
        <OfferWords mode={mode} local={local} place={place} offer={offer} />
        <OfferAction mode={mode} local={local} offer={offer} onUse={onUse} onFind={find} />
      </div>
      {local.error ? (
        <div style={{ padding: "0 24px 12px" }}>
          <InlineError mode={mode} size="body">
            {local.error}
          </InlineError>
        </div>
      ) : null}
      <OfferFoot mode={mode} local={local} place={place} offer={offer} onFind={find} />
      {finds ? (
        <FindModelsDialog mode={mode} local={local} onClose={() => setFinds(false)} />
      ) : null}
    </section>
  );
}
