/**
 * The branch's commits (Swift `CommitHistory`): a searchable list and, beside it or in a narrow
 * column in its place, the commit that is open. It shows what happened; nothing here rewrites it.
 */

import type { JSX } from "react";
import type { GitHistoryPort, HistoryCommit, HistoryPage } from "../../application/git-history.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { SearchField } from "../../ui/primitives/TextField.js";
import { useElementWidth } from "../../ui/primitives/use-element-width.js";
import {
  dividerAlpha,
  paletteFor,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { relativeOpened } from "../welcome/WelcomeRecentSpaceRow.js";
import { CommitDetail } from "./CommitDetail.js";
import { useGitHistory, type GitHistoryView } from "./use-git-history.js";

export interface CommitHistoryProps {
  mode: ThemeMode;
  port: GitHistoryPort;
  /** Attaches a file to the chat's next message. */
  onAttach: (file: File) => void;
}

/** List and commit side by side from here on; narrower, the diff would break every line. @provenance design */
const SPLIT_MIN_WIDTH = 520;

export function CommitHistory(props: CommitHistoryProps): JSX.Element {
  // Always mounted: the width is measured once the element is there.
  const [frame, width] = useElementWidth<HTMLDivElement>();
  return (
    <div ref={frame} style={{ flex: 1, minHeight: 0, minWidth: 0, display: "flex" }}>
      <HistoryBody {...props} split={(width ?? 0) >= SPLIT_MIN_WIDTH} />
    </div>
  );
}

function HistoryBody({
  mode,
  port,
  onAttach,
  split
}: CommitHistoryProps & { split: boolean }): JSX.Element {
  const view = useGitHistory(port);
  const { page, selected } = view;
  if (!page) {
    return view.failed ? (
      <EmptyState
        mode={mode}
        glyph="warning"
        role="alert"
        text={uiText("commitHistory.unavailable")}
        action={
          <Button mode={mode} variant="secondary" size="compact" onClick={() => void view.reload()}>
            {uiText("inspector.changes.tryAgain")}
          </Button>
        }
      />
    ) : (
      <EmptyState mode={mode} glyph="circle-notch" text={uiText("commitHistory.reading")} />
    );
  }
  if (!page.repo) {
    return <EmptyState mode={mode} glyph="warning" text={uiText("inspector.slot.noRepo")} />;
  }
  if (page.commits.length === 0 && view.query.trim() === "") {
    return <EmptyState mode={mode} glyph="seal-check" text={uiText("commitHistory.none")} />;
  }
  const open = selected ?? (split ? (page.commits[0] ?? null) : null);
  return (
    <>
      {split || !open ? (
        <CommitList mode={mode} view={view} page={page} openId={open?.id ?? null} split={split} />
      ) : null}
      {open ? (
        <CommitDetail
          key={open.id}
          mode={mode}
          commit={open}
          port={port}
          onAttach={onAttach}
          onBack={split ? undefined : () => view.select(null)}
          onUndone={(made) =>
            void view.reload().then((next) => {
              view.select(next?.commits.find((commit) => commit.id === made) ?? null);
            })
          }
        />
      ) : null}
    </>
  );
}

function CommitList({
  mode,
  view,
  page,
  openId,
  split
}: {
  mode: ThemeMode;
  view: GitHistoryView;
  page: HistoryPage;
  openId: string | null;
  split: boolean;
}): JSX.Element {
  const groups = [
    { title: uiText("commitHistory.unpushed"), commits: page.commits.filter((c) => c.unpushed) },
    { title: uiText("commitHistory.pushed"), commits: page.commits.filter((c) => !c.unpushed) }
  ].filter((group) => group.commits.length > 0);
  // Without a remote, or with everything pushed, a heading would say nothing.
  const headed = page.commits.some((commit) => commit.unpushed);
  const palette = paletteFor(mode);
  const muted = { ...sizeStyle("caption", "medium"), color: palette.inkMuted };
  return (
    <div
      style={{
        flex: split ? "5 1 0" : 1,
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        overflowY: "auto",
        padding: 8,
        gap: 2,
        ...(split
          ? { borderInlineEnd: `1px solid ${withAlpha(palette.borderSoft, dividerAlpha.hairline)}` }
          : {})
      }}
    >
      <SearchField
        mode={mode}
        size="compact"
        fluid
        value={view.query}
        placeholder={uiText("commitHistory.search")}
        aria-label={uiText("commitHistory.search")}
        onChange={(event) => view.setQuery(event.target.value)}
        onClear={() => view.setQuery("")}
        style={{ flexShrink: 0, marginBottom: 4 }}
      />
      {page.commits.length === 0 ? (
        <span role="status" style={{ ...muted, padding: 8 }}>
          {uiText("commitHistory.noMatch")}
        </span>
      ) : null}
      {groups.map((group) => (
        <section key={group.title} aria-label={group.title}>
          {headed ? (
            <h3 style={{ margin: 0, padding: "8px 8px 4px", ...muted }}>{group.title}</h3>
          ) : null}
          {group.commits.map((commit) => (
            <CommitRow
              key={commit.id}
              mode={mode}
              commit={commit}
              isOpen={commit.id === openId}
              onOpen={() => view.select(commit)}
            />
          ))}
        </section>
      ))}
      {page.more ? (
        <Button mode={mode} variant="secondary" size="compact" onClick={view.loadMore}>
          {uiText("commitHistory.more")}
        </Button>
      ) : null}
    </div>
  );
}

function CommitRow({
  mode,
  commit,
  isOpen,
  onOpen
}: {
  mode: ThemeMode;
  commit: HistoryCommit;
  isOpen: boolean;
  onOpen: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const line = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
  return (
    <button
      type="button"
      className="cx-hover-row"
      aria-current={isOpen || undefined}
      title={commit.title}
      onClick={onOpen}
      style={{
        width: "100%",
        display: "flex",
        flexDirection: "column",
        gap: 1,
        padding: 8,
        textAlign: "start",
        cursor: "default",
        ...(isOpen ? { background: palette.chromeFill } : {})
      }}
    >
      <span style={{ ...line, ...sizeStyle("bodySmall", "semibold"), color: palette.ink }}>
        {commit.title}
      </span>
      <span style={{ ...line, ...sizeStyle("caption"), color: palette.inkMuted }}>
        {commit.author} · {relativeOpened(commit.time)}
      </span>
    </button>
  );
}
