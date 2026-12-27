/**
 * The desk pet: the app icon's coffee cup (`>_` face, steam, heart) as SVG so
 * it can react to the agent. Mirrors Swift `CompanionPetView.swift`; poses are
 * CSS animations in `companion-pet.css` (global reduced-motion rules apply).
 * Mood comes from the runtime `companionMood` scalar; timing from
 * `domain/companion-pet-behavior.ts`.
 */

import type { CSSProperties, JSX, ReactNode } from "react";
import { useEffect, useState } from "react";
import {
  COMPANION_POSE_LABEL,
  initialCompanionBehavior,
  isCompanionPatting,
  nextCompanionChangeAt,
  observeCompanionMood,
  patCompanion,
  resolveCompanionPose,
  type CompanionPetMood,
  type CompanionPetPose
} from "../../domain/companion-pet-behavior.js";
import "./companion-pet.css";
import { uiText } from "../../i18n/ui-text.js";

const C = {
  cream: "#FCF2E3",
  creamLit: "#FFFEFA",
  creamMid: "#F3E0C4",
  creamShade: "#E8CFAD",
  innerShade: "#E3C9A6",
  bodyShade: "#B98152",
  handleLight: "#A8724A",
  outline: "#784A2E",
  coffee: "#5C3521",
  coffeeLit: "#735140",
  coffeeDeep: "#55321F",
  coffeeGlint: "#B6967B",
  // Brand apricot (`accentFill` bottom / fill / top, light values). Fixed rather than themed:
  // the sub-agent cups beside the pet are SVG files that cannot follow the theme.
  steamBase: "#EBA772",
  steamMid: "#EFB080",
  steamTop: "#F4B98D",
  // Glyph-sized marks need the line accent; the fill apricot is too pale for 5px text.
  spark: "#BE742E",
  heart: "#E0754F",
  blush: "#F29989",
  blushCore: "#EE7A68",
  ink: "#3B2417",
  drop: "#80B8E6"
} as const;

/** Bellied, almost spherical mug with a narrower mouth (same curve as Swift `drawCup`). */
const CUP_BODY =
  "M14.5 25 C8.5 29 7.5 41 12.5 49.5 C16.5 55.5 22.5 57.5 29 57.5 C35.5 57.5 41.5 55.5 45.5 49.5 C50.5 41 49.5 29 43.5 25 Z";

/** The shade band on the unlit right side (same curve as Swift `drawCup`). */
const CUP_SHADE =
  "M43.5 25 C49.5 29 50.5 41 45.5 49.5 C41.5 55.5 35.5 57.5 29 57.5 C35 56.2 39.4 53.6 42 48.4 C45.6 41 45.4 31.4 41 26 Z";

/** Gradients for the cup, lit from the upper left like the sub-agent cup icons. */
function PetPaints(): JSX.Element {
  return (
    <defs>
      <radialGradient id="cx-pet-ceramic" cx="0.3" cy="0.2" r="0.95">
        <stop offset="0" stopColor={C.creamLit} />
        <stop offset="0.4" stopColor={C.cream} />
        <stop offset="0.8" stopColor={C.creamMid} />
        <stop offset="1" stopColor={C.creamShade} />
      </radialGradient>
      <linearGradient id="cx-pet-inside" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor={C.innerShade} />
        <stop offset="0.55" stopColor={C.cream} />
        <stop offset="1" stopColor={C.creamLit} />
      </linearGradient>
      <radialGradient id="cx-pet-coffee" cx="0.4" cy="0.62" r="0.62">
        <stop offset="0" stopColor={C.coffeeLit} />
        <stop offset="0.6" stopColor={C.coffee} />
        <stop offset="1" stopColor={C.coffeeDeep} />
      </radialGradient>
      <radialGradient id="cx-pet-blush">
        <stop offset="0" stopColor={C.blushCore} stopOpacity={0.9} />
        <stop offset="0.5" stopColor={C.blush} stopOpacity={0.55} />
        <stop offset="1" stopColor={C.blush} stopOpacity={0} />
      </radialGradient>
      <linearGradient id="cx-pet-steam-rise" x1="0" y1="1" x2="0" y2="0">
        <stop offset="0" stopColor={C.steamBase} />
        <stop offset="0.5" stopColor={C.steamMid} />
        <stop offset="1" stopColor={C.steamTop} stopOpacity={0.75} />
      </linearGradient>
    </defs>
  );
}

/** Same heart curve as Swift `CompanionPetRenderer.heartPath`. */
export function heartPath(cx: number, cy: number, s: number): string {
  const p = (x: number, y: number): string => `${cx + x * s} ${cy + y * s}`;
  return [
    `M${p(0, 0.4)}`,
    `C${p(-0.2, 0.2)} ${p(-0.5, 0.1)} ${p(-0.5, -0.1)}`,
    `C${p(-0.5, -0.45)} ${p(-0.05, -0.45)} ${p(0, -0.25)}`,
    `C${p(0.05, -0.45)} ${p(0.5, -0.45)} ${p(0.5, -0.1)}`,
    `C${p(0.5, 0.1)} ${p(0.2, 0.2)} ${p(0, 0.4)}Z`
  ].join(" ");
}

function Eyes({ pose, patting }: { pose: CompanionPetPose; patting: boolean }): JSX.Element {
  const stroke = {
    stroke: C.ink,
    strokeWidth: 2.3,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    fill: "none"
  } as const;
  if (patting || pose === "celebrating") return <path d="M20.5 42 L23 38.8 L25.5 42" {...stroke} />;
  if (pose === "sleeping") return <path d="M20.5 41 Q23 43 25.5 41" {...stroke} />;
  if (pose === "failed") return <path d="M20.8 38 L25 42.5 M25 38 L20.8 42.5" {...stroke} />;
  return (
    <g transform={pose === "thinking" ? "translate(0 -1)" : undefined}>
      <path className="cx-pet-eye" d="M20.5 37.5 L25 40.5 L20.5 43.5" {...stroke} />
    </g>
  );
}

function Bubble({ pose }: { pose: CompanionPetPose }): JSX.Element | null {
  switch (pose) {
    case "thinking":
      return (
        <g>
          <circle cx={41.2} cy={19.7} r={1.2} fill={C.cream} stroke={C.outline} strokeWidth={1} />
          <rect
            x={41}
            y={5}
            width={20}
            height={11}
            rx={5.5}
            fill={C.cream}
            stroke={C.outline}
            strokeWidth={1.2}
          />
          {[0, 1, 2].map((i) => (
            <circle
              key={i}
              className="cx-pet-dot"
              cx={45.5 + i * 5.5}
              cy={10.5}
              r={1.6}
              fill={C.ink}
              opacity={0.75}
              style={{ animationDelay: `${i * 0.22}s` }}
            />
          ))}
        </g>
      );
    case "waiting":
      return (
        <g transform="translate(50 10)">
          <g className="cx-pet-pulse">
            <rect
              x={-8}
              y={-7}
              width={16}
              height={14}
              rx={7}
              fill="#fff"
              stroke={C.outline}
              strokeWidth={1.3}
            />
            <text
              x={0}
              y={0.5}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={10}
              fontWeight={900}
              fill={C.heart}
            >
              ?
            </text>
          </g>
        </g>
      );
    case "sleeping":
      return (
        <g>
          {[0, 1, 2].map((i) => (
            <text
              key={i}
              className="cx-pet-z"
              x={42}
              y={21}
              fontSize={6}
              fontWeight={700}
              fill={C.outline}
            >
              {uiText("chat.pet.sleepGlyph")}
            </text>
          ))}
        </g>
      );
    case "celebrating":
      return <path className="cx-pet-heart" d={heartPath(46, 21, 9)} fill={C.heart} />;
    case "failed":
      return (
        <path
          className="cx-pet-drop"
          d="M7.5 26.5 Q4.5 31 7.5 32 Q10.5 31 7.5 26.5Z"
          fill={C.drop}
        />
      );
    default:
      return null;
  }
}

function PetBody({ pose, patting }: { pose: CompanionPetPose; patting: boolean }): JSX.Element {
  return (
    <g className="cx-pet-body">
      <circle cx={51} cy={37} r={6} fill="none" stroke={C.outline} strokeWidth={3.4} />
      <path
        d="M52.33 30.73 A6.4 6.4 0 0 1 57.21 35.45"
        fill="none"
        stroke={C.handleLight}
        strokeWidth={1}
        strokeLinecap="round"
      />
      <path d={CUP_BODY} fill="url(#cx-pet-ceramic)" />
      <path d={CUP_SHADE} fill={C.bodyShade} opacity={0.24} />
      <path
        d="M13.4 31.2 C11.8 35.4 11.9 40.6 13.6 44.6"
        fill="none"
        stroke="#fff"
        strokeWidth={1.8}
        strokeLinecap="round"
        opacity={0.9}
      />
      <path d={CUP_BODY} fill="none" stroke={C.outline} strokeWidth={2.2} strokeLinejoin="round" />
      <ellipse
        cx={29}
        cy={25}
        rx={14.5}
        ry={3.6}
        fill="url(#cx-pet-inside)"
        stroke={C.outline}
        strokeWidth={2.2}
      />
      <ellipse cx={29} cy={25.6} rx={11.8} ry={2.6} fill="url(#cx-pet-coffee)" />
      {/* the rim's shadow on the coffee */}
      <path
        d="M17.2 25.6 A11.8 2.6 0 0 1 40.8 25.6 A11.8 1.1 0 0 0 17.2 25.6 Z"
        fill={C.ink}
        opacity={0.24}
      />
      <ellipse cx={25} cy={26.45} rx={3.3} ry={0.65} fill={C.coffeeGlint} opacity={0.85} />
      <ellipse cx={16.1} cy={46.5} rx={3} ry={1.8} fill="url(#cx-pet-blush)" />
      <ellipse cx={40.9} cy={46.5} rx={3} ry={1.8} fill="url(#cx-pet-blush)" />
      <Eyes pose={pose} patting={patting} />
      <path
        className="cx-pet-cursor"
        d="M28 44.5 L34.5 44.5"
        stroke={C.ink}
        strokeWidth={2.3}
        strokeLinecap="round"
      />
      <g
        className="cx-pet-steam"
        fill="none"
        stroke="url(#cx-pet-steam-rise)"
        strokeWidth={2.3}
        strokeLinecap="round"
      >
        {[22, 29, 36].map((x) => (
          <path
            key={x}
            className="cx-pet-wisp"
            d={`M${x} 20 C${x - 3} 17 ${x + 3} 14.5 ${x} 11.5`}
          />
        ))}
      </g>
      {pose === "writing" ? (
        <g fontFamily="ui-monospace, monospace" fontSize={5.5} fontWeight={800} fill={C.spark}>
          {["{", ";", "}"].map((glyph) => (
            <text key={glyph} className="cx-pet-spark" x={37} y={43}>
              {glyph}
            </text>
          ))}
        </g>
      ) : null}
    </g>
  );
}

/** The cup and its bubble for one pose, inside the pet's 64-unit box. */
export function CompanionPetArt({
  pose,
  patting = false
}: {
  pose: CompanionPetPose;
  patting?: boolean;
}): JSX.Element {
  return (
    <>
      <PetPaints />
      <PetBody pose={pose} patting={patting} />
      <Bubble pose={pose} />
    </>
  );
}

export function CompanionPet({
  mood,
  cups
}: {
  mood: CompanionPetMood;
  /** Sub-agent cups standing left of the pet (`SubAgentCups`). */
  cups?: ReactNode;
}): JSX.Element {
  const [behavior, setBehavior] = useState(() => initialCompanionBehavior(mood, Date.now()));
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const at = Date.now();
    setBehavior((current) => observeCompanionMood(current, mood, at));
    setNow(at);
  }, [mood]);

  // Wake up exactly when a celebration, pat or doze boundary passes.
  useEffect(() => {
    const at = nextCompanionChangeAt(behavior, now);
    if (at === null) return;
    const id = window.setTimeout(() => setNow(Date.now()), Math.max(0, at - Date.now()) + 16);
    return () => window.clearTimeout(id);
  }, [behavior, now]);

  const pose = resolveCompanionPose(behavior, now);
  const patting = isCompanionPatting(behavior, now);
  const label = COMPANION_POSE_LABEL[pose];

  return (
    <div className="cx-pet-perch">
      {cups}
      <button
        type="button"
        className={`cx-pet cx-pet--${pose}${patting ? " cx-pet--pat" : ""}`}
        aria-label={uiText("chat.pet.label", { pose: label })}
        title={label}
        onClick={() => {
          const at = Date.now();
          setBehavior((current) => patCompanion(current, at));
          setNow(at);
        }}
      >
        <svg viewBox="0 0 64 64" width={56} height={56} aria-hidden="true">
          <CompanionPetArt pose={pose} patting={patting} />
          {patting ? (
            <g key={behavior.lastPat ?? 0} fill={C.heart}>
              {[-125, -90, -55].map((angle) => (
                <path
                  key={angle}
                  className="cx-pet-pat-heart"
                  d={heartPath(29, 20, 5.5)}
                  style={
                    {
                      "--dx": `${Math.cos((angle * Math.PI) / 180) * 16}px`,
                      "--dy": `${Math.sin((angle * Math.PI) / 180) * 16}px`
                    } as CSSProperties
                  }
                />
              ))}
            </g>
          ) : null}
        </svg>
      </button>
    </div>
  );
}
