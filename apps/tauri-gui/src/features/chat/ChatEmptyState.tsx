/**
 * An empty conversation (Chat and Code): the greeting above the composer and one
 * row of starters below it, both centered on the window axis at the composer's
 * width. The composer itself stays the conversation's own — these two pieces
 * only frame it. Incognito swaps the greeting for its title and the starters
 * for the three facts of what incognito means.
 */

import { useLayoutEffect, useRef, useState, type CSSProperties, type JSX } from "react";
import { Chip } from "../../ui/primitives/Chip.js";
import { windowAxisColumnStyle } from "../../ui/primitives/window-axis.js";
import { roleStyle, typeScale, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { useConversationGreeting } from "../welcome/use-start-greeting.js";

export type EmptySurface = "chat" | "code";

/**
 * Where the composer's centre stands in the empty stage, as a share of the stage's height
 * counted from its top (the upper third).
 * @provenance design
 */
export const COMPOSER_CENTRE_RATIO = 0.36;

export interface StageGeometry {
  /** Height of the stage (the conversation column). */
  stage: number;
  /** Height of the composer. */
  composer: number;
  /** What sits above the greeting inside the stage (banners). */
  above: number;
}

/** The greeting region's height that puts the composer's centre at `COMPOSER_CENTRE_RATIO` of the stage. */
export function stageHeadHeight({ stage, composer, above }: StageGeometry): number {
  return Math.max(0, COMPOSER_CENTRE_RATIO * stage - composer / 2 - above);
}

/**
 * The head's height for the stage it sits in, re-measured as the stage, the composer or the starters
 * resize; `null` until measured (the head then takes the free space above the composer). The stage
 * ends where the starters region ends, so a bottom terminal below it is not counted.
 */
function useStageHeadHeight(head: { current: HTMLElement | null }): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = head.current;
    const section = el?.parentElement;
    const composer = section?.querySelector<HTMLElement>("[data-composer-stage]");
    const starters = section?.querySelector<HTMLElement>('[data-empty-stage="starters"]');
    if (!el || !section || !composer || !starters) return;
    const measure = (): void => {
      const top = section.getBoundingClientRect().top;
      setHeight(
        stageHeadHeight({
          stage: starters.getBoundingClientRect().bottom - top,
          composer: composer.getBoundingClientRect().height,
          above: el.getBoundingClientRect().top - top
        })
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(section);
    observer.observe(composer);
    observer.observe(starters);
    return () => observer.disconnect();
  }, [head]);
  return height;
}

export interface StarterPill {
  id: string;
  label: string;
  /** Fills the composer; absent for the pill that opens the file picker. */
  prompt?: string;
}

/** The pills under the composer, in reading order. */
export function starterPills(surface: EmptySurface): StarterPill[] {
  return surface === "chat"
    ? [
        {
          id: "think",
          label: uiText("chat.emptyState.chat.thinkTitle"),
          prompt: uiText("chat.emptyState.chat.thinkCopy")
        },
        { id: "read", label: uiText("chat.emptyState.chat.readTitle") },
        {
          id: "make",
          label: uiText("chat.emptyState.chat.makeTitle"),
          prompt: uiText("chat.emptyState.chat.makeCopy")
        }
      ]
    : [
        {
          id: "review",
          label: uiText("chat.emptyState.code.reviewTitle"),
          prompt: uiText("chat.emptyState.code.reviewCopy")
        },
        {
          id: "fix",
          label: uiText("chat.emptyState.code.fixTitle"),
          prompt: uiText("chat.emptyState.code.fixCopy")
        },
        {
          id: "ship",
          label: uiText("chat.emptyState.code.shipTitle"),
          prompt: uiText("chat.emptyState.code.shipCopy")
        }
      ];
}

const INCOGNITO_FACTS: ReadonlyArray<{ id: string; label: string; hint: string }> = [
  {
    id: "notSaved",
    label: uiText("chat.emptyState.incognito.notSavedTitle"),
    hint: uiText("chat.emptyState.incognito.notSavedCopy")
  },
  {
    id: "notRemembered",
    label: uiText("chat.emptyState.incognito.notRememberedTitle"),
    hint: uiText("chat.emptyState.incognito.notRememberedCopy")
  },
  {
    id: "gone",
    label: uiText("chat.emptyState.incognito.goneTitle"),
    hint: uiText("chat.emptyState.incognito.goneCopy")
  }
];

/** `minHeight` keeps the greeting on screen when the window is too short for the ratio. */
const HEAD_STYLE: CSSProperties = {
  flex: "1 1 0",
  minHeight: "min-content",
  display: "flex",
  flexDirection: "column",
  justifyContent: "flex-end",
  padding: "24px 24px 16px"
};

const STARTERS_STYLE: CSSProperties = {
  flex: "1 1 0",
  minHeight: 0,
  padding: "12px 24px 0"
};

export interface EmptyConversationHeadProps {
  mode: ThemeMode;
  surface: EmptySurface;
  incognito?: boolean;
}

/** The greeting (or the incognito title) over the composer. */
export function EmptyConversationHead({
  mode,
  surface,
  incognito = false
}: EmptyConversationHeadProps): JSX.Element {
  const greeting = useConversationGreeting(surface);
  const isIncognito = incognito && surface === "chat";
  const headRef = useRef<HTMLDivElement | null>(null);
  const height = useStageHeadHeight(headRef);
  return (
    <div
      ref={headRef}
      data-empty-stage="head"
      style={height === null ? HEAD_STYLE : { ...HEAD_STYLE, flex: "0 0 auto", height }}
    >
      <h1
        style={{
          ...windowAxisColumnStyle(typeScale.composerMaxWidth),
          // Only the block margins: the inline ones are the column's `auto` centring.
          marginTop: 0,
          marginBottom: 0,
          textAlign: "center",
          color: paletteFor(mode).ink,
          ...roleStyle("pageTitle")
        }}
      >
        {isIncognito ? uiText("chat.emptyState.incognito.heroTitle") : greeting}
      </h1>
    </div>
  );
}

export interface EmptyConversationStartersProps {
  mode: ThemeMode;
  surface: EmptySurface;
  incognito?: boolean;
  /** Fills the composer draft and focuses it. */
  onFillComposer: (text: string) => void;
  /** Opens the composer's attach-file picker. */
  onAttach: () => void;
}

/** The starters under the composer: pills that fill or attach, or the incognito facts. */
export function EmptyConversationStarters({
  mode,
  surface,
  incognito = false,
  onFillComposer,
  onAttach
}: EmptyConversationStartersProps): JSX.Element {
  const isIncognito = incognito && surface === "chat";
  return (
    <div data-empty-stage="starters" style={STARTERS_STYLE}>
      <div
        style={{
          ...windowAxisColumnStyle(typeScale.composerMaxWidth),
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: 8
        }}
      >
        {isIncognito
          ? INCOGNITO_FACTS.map((fact) => (
              <Chip key={fact.id} mode={mode} title={fact.hint}>
                {fact.label}
              </Chip>
            ))
          : starterPills(surface).map((pill) => (
              <Chip
                key={pill.id}
                mode={mode}
                {...(pill.prompt === undefined ? {} : { title: pill.prompt })}
                onClick={() =>
                  pill.prompt === undefined ? onAttach() : onFillComposer(pill.prompt)
                }
              >
                {pill.label}
              </Chip>
            ))}
      </div>
    </div>
  );
}
