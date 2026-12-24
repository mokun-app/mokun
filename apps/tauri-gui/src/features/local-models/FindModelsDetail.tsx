/** The right side of "Find models": the selected model with its maker and facts, its versions and the one button. */

import type { JSX } from "react";
import type { LocalSearchRow } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { openExternalUrl } from "../../infrastructure/tauri/desktop-bridge.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { ModalDivider } from "../../ui/primitives/Dialog.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import {
  iconSizes,
  paletteFor,
  roleStyle,
  sizeStyle,
  tileSizes,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { SettingsAccentLink } from "../settings/settings-controls.js";
import { FindModelsVersions } from "./FindModelsVersions.js";
import {
  abilitiesOf,
  downloadsText,
  factsOf,
  usageText,
  versionAction
} from "./find-models-words.js";
import { ModelMakerLogo } from "./ModelMakerLogo.js";
import type { FindModels } from "./use-find-models.js";
import type { LocalModels } from "./use-local-models.js";
import { makerName, type ModelMakers } from "./use-model-makers.js";

/** Who made it, and who packed the files where that is somebody else or there is a choice. */
function Origin({
  mode,
  result,
  find,
  makers
}: {
  mode: ThemeMode;
  result: LocalSearchRow;
  find: FindModels;
  makers: ModelMakers;
}): JSX.Element {
  const { packing } = find;
  const choice = result.packings.length > 1;
  const packedBy = packing ? uiText("localModels.find.packedBy", { name: packing.packer }) : "";
  return (
    <span
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        columnGap: 4,
        ...sizeStyle("bodySmall"),
        color: paletteFor(mode).inkSecondary
      }}
    >
      {result.maker ? makerName(makers, result.maker) : null}
      {packing && (choice || packing.packer !== result.maker) ? (
        <>
          {result.maker ? <span aria-hidden="true">·</span> : null}
          {choice ? (
            <PopupMenuButton
              mode={mode}
              variant="plain"
              ariaLabel={packedBy}
              value={packing.repo}
              options={result.packings.map(({ repo, packer, downloads }) => ({
                value: repo,
                label: packer,
                description: downloadsText(downloads)
              }))}
              onSelect={find.takeFrom}
              trigger={
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  {packedBy}
                  <PhosphorGlyph id="caret-down" size={iconSizes.chevron} />
                </span>
              }
            />
          ) : (
            packedBy
          )}
        </>
      ) : null}
    </span>
  );
}

function Head({
  mode,
  result,
  find,
  makers
}: {
  mode: ThemeMode;
  result: LocalSearchRow;
  find: FindModels;
  makers: ModelMakers;
}): JSX.Element {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <ModelMakerLogo
        mode={mode}
        maker={result.maker}
        model={result.name}
        makers={makers}
        size={tileSizes.xl}
      />
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <h3
          style={{
            margin: 0,
            ...roleStyle("panelTitle"),
            color: paletteFor(mode).ink,
            overflowWrap: "anywhere"
          }}
        >
          {result.name}
        </h3>
        <Origin mode={mode} result={result} find={find} makers={makers} />
      </div>
      <SettingsAccentLink
        mode={mode}
        label={uiText("localModels.find.card")}
        glyph="arrow-square-out"
        onClick={() =>
          void openExternalUrl(`https://huggingface.co/${find.repo}`).catch(() => undefined)
        }
      />
    </div>
  );
}

/** The description, what the model can do, and its facts side by side, each under its name. */
function About({ mode, result }: { mode: ThemeMode; result: LocalSearchRow }): JSX.Element {
  const palette = paletteFor(mode);
  const abilities = abilitiesOf(result);
  const facts = factsOf(result);
  const line = `1px solid ${palette.borderSoft}`;
  return (
    <>
      {result.description ? (
        <p style={{ margin: 0, ...sizeStyle("body"), color: palette.inkSecondary }}>
          {result.description}
        </p>
      ) : null}
      {abilities.length > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {abilities.map(({ id, glyph, title }) => (
            <Chip key={id} mode={mode} glyph={glyph}>
              {title}
            </Chip>
          ))}
        </div>
      ) : null}
      {facts.length > 0 ? (
        <dl style={{ display: "flex", margin: 0, padding: "6px 0", borderBlock: line }}>
          {facts.map(({ name, value }, index) => (
            <div
              key={name}
              style={{
                flex: 1,
                minWidth: 0,
                ...(index > 0 ? { borderInlineStart: line, paddingInlineStart: 12 } : {})
              }}
            >
              <dt style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{name}</dt>
              <dd
                title={value}
                style={{
                  margin: 0,
                  ...sizeStyle("bodySmall", "semibold"),
                  color: palette.ink,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap"
                }}
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </>
  );
}

export function FindModelsDetail({
  mode,
  find,
  local,
  onStarted
}: {
  mode: ThemeMode;
  find: FindModels;
  local: LocalModels;
  /** The download is queued. */
  onStarted: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const { selected: result, version } = find;
  if (!result) return <div style={{ flex: 1 }} />;
  const downloading =
    local.status?.downloads.some((row) => row.id === `${find.repo}:${version?.version}`) ?? false;
  const needsAgreement = find.repository?.gated === true;
  const action = versionAction(version, local.library, downloading);
  const start = async (): Promise<void> => {
    if (version && find.repo && (await local.download(find.repo, version.version))) onStarted();
  };
  return (
    <section
      aria-label={result.name}
      style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}
    >
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 16,
          padding: "20px 24px"
        }}
      >
        <Head mode={mode} result={result} find={find} makers={local.makers} />
        <About mode={mode} result={result} />
        <FindModelsVersions mode={mode} find={find} local={local} />
        {find.packing ? (
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
            {usageText(find.packing, Date.now())}
          </span>
        ) : null}
      </div>
      <ModalDivider mode={mode} />
      <footer
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "14px 24px",
          background: palette.sidebarBackground
        }}
      >
        <div
          style={{ flex: 1, minWidth: 0, ...sizeStyle("bodySmall"), color: palette.inkSecondary }}
        >
          {local.error && local.errorId === find.repo ? (
            <InlineError mode={mode} size="body">
              {local.error}
            </InlineError>
          ) : needsAgreement ? (
            uiText("localModels.hub.first")
          ) : (
            action.hint
          )}
        </div>
        <Button
          mode={mode}
          size="large"
          variant={action.warns ? "secondary" : "primary"}
          disabled={!action.enabled || local.busyId !== null || needsAgreement}
          onClick={() => void start()}
        >
          {action.label}
        </Button>
      </footer>
    </section>
  );
}
