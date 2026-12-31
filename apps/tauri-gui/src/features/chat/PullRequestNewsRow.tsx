/**
 * News on the chat's pull request, one quiet event line each. The row is the
 * runtime's, not the user's: no bubble and no message actions. Names and
 * comments are other people's words and stay plain text.
 */

import type { JSX, ReactNode } from "react";
import type { PullRequestNewsItem, PullRequestNewsView } from "../../domain/pull-request-news.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { MarkdownWebLink } from "./MarkdownWebLink.js";

/** @provenance design Lines of a comment shown in the chat; the rest is on GitHub. */
const COMMENT_LINES = 3;

function Headline({
  mode,
  item,
  number
}: {
  mode: ThemeMode;
  item: PullRequestNewsItem;
  number: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const failed = item.kind === "check_failed";
  const mono = { fontFamily: fontStacks.mono, ...sizeStyle("monoCaption") } as const;
  const place =
    item.kind === "commented" && item.path
      ? `${item.path}${item.line ? `:${item.line}` : ""}`
      : null;
  return (
    <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 6 }}>
      <span
        aria-hidden="true"
        style={{ display: "inline-flex", color: failed ? palette.danger : palette.inkMuted }}
      >
        <PhosphorGlyph id={failed ? "x" : "chat-circle"} size={iconSizes.caption} />
      </span>
      {item.kind === "check_failed" ? (
        <>
          <span>{uiText("chat.prNews.checkFailed")}</span>
          <span style={mono}>{item.name}</span>
          <span style={{ color: palette.inkMuted }}>
            {uiText("chat.prNews.inPullRequest", { number })}
          </span>
        </>
      ) : (
        <>
          <span>{uiText("chat.prNews.commented", { author: item.author, number })}</span>
          {place ? <span style={{ ...mono, color: palette.inkMuted }}>{place}</span> : null}
        </>
      )}
    </span>
  );
}

function EventLine({
  mode,
  url,
  children
}: {
  mode: ThemeMode;
  url: string | undefined;
  children: ReactNode;
}): JSX.Element {
  if (!url) return <div>{children}</div>;
  return (
    <MarkdownWebLink
      mode={mode}
      href={url}
      style={{ display: "block", color: "inherit", textDecoration: "none" }}
    >
      {children}
    </MarkdownWebLink>
  );
}

export function PullRequestNewsRow({
  mode,
  news
}: {
  mode: ThemeMode;
  news: PullRequestNewsView;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      data-role="pull-request-news"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        padding: "4px 0",
        ...sizeStyle("bodySmall"),
        color: palette.ink,
        overflowWrap: "anywhere"
      }}
    >
      {news.items.map((item, index) => (
        <EventLine key={index} mode={mode} url={item.url}>
          <Headline mode={mode} item={item} number={news.number} />
          {item.kind === "commented" ? (
            <span
              style={{
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: COMMENT_LINES,
                overflow: "hidden",
                whiteSpace: "pre-wrap",
                paddingInlineStart: iconSizes.caption + 6,
                color: palette.inkSecondary
              }}
            >
              {item.text}
            </span>
          ) : null}
        </EventLine>
      ))}
    </div>
  );
}
