/**
 * A stretch of browser calls as one card in the turn rail (runtime `browser.card`, the presentation plane
 * folds it): a header with the run's state ("Working · 5 steps"), the page in a small browser window
 * (the pane's newest picture, live while the agent works), the page's title when it says more than the
 * address, the newest steps with older ones folded, and "Open in browser" with "Save as flow" beside it.
 * The window opens the pane on that page. Steps in the user's own browser name it in the header, show only a
 * screenshot and lead nowhere in the pane. The strings arrive in the user's language; this only draws them.
 */

import { useState, type JSX } from "react";
import type { BrowserStepCardView } from "../../domain/presentation-browser-step.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import {
  elevation,
  fontStacks,
  opacity,
  paletteFor,
  proseMatchedSize,
  radii,
  sizeStyle,
  weights,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import {
  BrowserCardHeader,
  BrowserStepActions,
  browserOutcome,
  ellipsis
} from "./BrowserStepCardParts.js";
import { BrowserStepPreview } from "./BrowserStepPreview.js";
import { BrowserStepList } from "./BrowserStepList.js";
import { cardWhere } from "./browser-step-card-model.js";
import { useBrowserStepHost } from "./browser-step-host.js";
import { turnActivityMetrics } from "./chat-gutter.js";
import { useStepImageHost } from "./step-image-host.js";
import { useBrowserStepSave } from "./use-browser-step-save.js";

/** The card is a preview, not a column: it keeps a reading width. @provenance design */
const CARD_MAX_WIDTH = 480;

export function BrowserStepCard({
  mode,
  card,
  chatFontSize,
  enter = false,
  indent = turnActivityMetrics.columnWidth + turnActivityMetrics.iconTextGap
}: {
  mode: ThemeMode;
  card: BrowserStepCardView;
  chatFontSize: number;
  /** The card was appended to a live group: it fades in once. */
  enter?: boolean;
  /** Where the card starts, from the rail's content edge. */
  indent?: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  // The pane's host: none for steps in the user's own browser, which the pane cannot open, show or replay.
  const paneHost = useBrowserStepHost();
  const host = card.ownBrowser ? null : paneHost;
  const showsWindow = !card.ownBrowser || card.image !== undefined;
  const imageHost = useStepImageHost();
  const [expanded, setExpanded] = useState(false);
  const save = useBrowserStepSave(mode, host, card.stepIds);
  const where = cardWhere(card);
  const page = host && card.show ? host.pageOf(card.show) : null;
  const pageTitle = page?.title ?? "";
  const address = `${where.host}${where.path}`;
  const label = pageTitle || where.host || card.title;
  const heading = showsWindow ? (pageTitle === where.host ? "" : pageTitle) : where.host;
  const open = (): void => {
    if (host) host.show(card.show ?? { url: "" });
  };

  return (
    <li
      {...(enter ? { className: "cx-row-in" } : {})}
      data-kind="browser-card"
      data-phase={card.phase}
      style={{
        minWidth: 0,
        marginInlineStart: indent
      }}
    >
      <article
        style={{
          width: "100%",
          maxWidth: CARD_MAX_WIDTH,
          borderRadius: radii.card,
          background: palette.panelBackground,
          boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, opacity.nearSolid)}, ${elevation("raised")}`,
          fontFamily: fontStacks.chrome
        }}
      >
        <BrowserCardHeader
          mode={mode}
          title={card.ownBrowser ?? uiText("browser.pane.title")}
          phase={card.phase}
          stepCount={uiText("chat.turn.steps", { count: card.count })}
          chatFontSize={chatFontSize}
        />
        {showsWindow ? (
          <div style={{ padding: "0 16px 14px" }}>
            <BrowserStepPreview
              mode={mode}
              imageHost={imageHost}
              imageRef={card.image}
              host={page ? where.host : ""}
              address={address}
              favicon={page?.favicon}
              alt={label}
              live={browserOutcome(card.phase) === "running"}
              onOpen={host ? open : null}
            />
          </div>
        ) : null}
        <div style={{ display: "grid", gap: 14, padding: "0 16px 16px" }}>
          {heading ? (
            <span
              data-role="browser-card-title"
              style={{
                ...ellipsis,
                fontSize: proseMatchedSize(chatFontSize),
                fontWeight: weights.semibold,
                color: palette.ink
              }}
            >
              {heading}
            </span>
          ) : null}
          <BrowserStepList
            mode={mode}
            card={card}
            expanded={expanded}
            onToggle={() => setExpanded(!expanded)}
          />
          <BrowserStepActions
            mode={mode}
            title={label}
            canOpen={host !== null}
            canSave={host !== null && card.phase === "completed"}
            onOpen={open}
            onSave={save.start}
          />
        </div>
        {save.saved ? (
          <div
            data-role="browser-card-saved"
            style={{ padding: "0 16px 14px", ...sizeStyle("caption"), color: palette.inkSecondary }}
          >
            {uiText("browser.stepCard.saved", { name: save.saved.name, count: save.saved.steps })}
          </div>
        ) : null}
        {save.failure ? (
          <div style={{ padding: "0 16px 14px" }}>
            <InlineError mode={mode}>{save.failure}</InlineError>
          </div>
        ) : null}
      </article>
      {save.layer}
    </li>
  );
}
