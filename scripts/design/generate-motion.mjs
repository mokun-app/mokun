#!/usr/bin/env node
// Motion generator: `contracts/motion.json` (timed steps, springs, appear, swap, alive, slide) in, the
// Mac Swift constants, the shared MokunGUIKit `slide` constants (Mac + Companion), the Android Kotlin
// tokens and the Tauri TypeScript + CSS variables out.
// Run `npm run motion:generate` after editing the contract; `motion-generate.test.mjs` fails on stale output.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const CONTRACT_PATH = path.join(REPO_ROOT, "contracts/motion.json");

const SWIFT_OUT = "packages/swift-gui/Mokun/App/MokunMotion+Tokens.generated.swift";
const TS_OUT = "apps/tauri-gui/src/ui/theme/motion.generated.ts";
const CSS_OUT = "apps/tauri-gui/src/ui/theme/motion.generated.css";
const KIT_OUT = "packages/MokunGUIKit/Sources/MokunGUIKit/SlideMotion+Tokens.generated.swift";
const KOTLIN_OUT =
  "packages/android-gui/design/src/main/kotlin/app/mokun/design/tokens/MotionTokens.generated.kt";
const HEADER =
  "GENERATED from contracts/motion.json by scripts/design/generate-motion.mjs — do not edit; run `npm run motion:generate`.";

/** Points of the sampled CSS spring easing. */
export const SPRING_SAMPLES = 40;
/** The spring counts as settled once it stays within this fraction of its target. */
export const SETTLE_BAND = 0.01;

export function loadContract() {
  return JSON.parse(readFileSync(CONTRACT_PATH, "utf8"));
}

/**
 * Step response of a damped spring released from 0 toward 1 (SwiftUI's `spring(response:dampingFraction:)`:
 * natural frequency 2π / response, damping ratio = dampingFraction). Returns position at time t seconds.
 */
export function springPosition(response, damping, t) {
  const w0 = (2 * Math.PI) / response;
  if (damping > 1) {
    const root = w0 * Math.sqrt(damping * damping - 1);
    const s1 = -damping * w0 + root;
    const s2 = -damping * w0 - root;
    return 1 - (s2 * Math.exp(s1 * t) - s1 * Math.exp(s2 * t)) / (s2 - s1);
  }
  if (damping === 1) return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  const decay = damping * w0;
  const wd = w0 * Math.sqrt(1 - damping * damping);
  return 1 - Math.exp(-decay * t) * (Math.cos(wd * t) + (decay / wd) * Math.sin(wd * t));
}

/**
 * Seconds after which the spring stays inside the settle band, rounded up to a millisecond. An
 * under-damped spring is bounded by its envelope; a critically or over-damped one is found by
 * scanning back from a time far past its slowest decay.
 */
export function springSettleSeconds(response, damping) {
  const w0 = (2 * Math.PI) / response;
  if (damping < 1) {
    const t = Math.log(1 / Math.sqrt(1 - damping * damping) / SETTLE_BAND) / (damping * w0);
    return Math.ceil(t * 1000) / 1000;
  }
  const slowest = w0 * (damping - Math.sqrt(Math.max(damping * damping - 1, 0)));
  const horizon = (Math.log(1 / SETTLE_BAND) + 10) / slowest;
  for (let ms = Math.ceil(horizon * 1000); ms > 0; ms -= 1) {
    if (Math.abs(springPosition(response, damping, ms / 1000) - 1) > SETTLE_BAND)
      return (ms + 1) / 1000;
  }
  return 0;
}

/** The spring as `samples + 1` evenly spaced points over its settle time, 3 decimals, the last exactly 1. */
export function springSamples(response, damping, samples = SPRING_SAMPLES) {
  const settle = springSettleSeconds(response, damping);
  return Array.from({ length: samples + 1 }, (_, i) =>
    i === samples ? 1 : Number(springPosition(response, damping, (settle * i) / samples).toFixed(3))
  );
}

const num = (n) => String(Number(n.toFixed(6)));
const linearEasing = (points) => `linear(${points.map(num).join(", ")})`;
const bezier = (c) => `cubic-bezier(${c.map(num).join(", ")})`;

/** Everything the three outputs print, derived once from the contract. */
export function computeMotion(contract) {
  const springs = Object.entries(contract.springs).map(([name, s]) => {
    const points = springSamples(s.response, s.damping);
    return {
      name,
      ...s,
      settleMs: Math.round(springSettleSeconds(s.response, s.damping) * 1000),
      points
    };
  });
  const steps = Object.entries(contract.steps).map(([name, s]) => ({ name, ...s }));
  return { steps, springs };
}

const swiftNum = (n) => String(Number(n.toFixed(6)));

function swiftOutput(contract) {
  const { steps, springs } = computeMotion(contract);
  const lines = [
    `// ${HEADER}`,
    "",
    "import CoreGraphics",
    "import Foundation",
    "",
    "/// A CSS cubic-bezier as `Animation.timingCurve` takes it.",
    "struct MokunBezier {",
    "    let x1: Double",
    "    let y1: Double",
    "    let x2: Double",
    "    let y2: Double",
    "}",
    "",
    "/// The numbers of `contracts/motion.json`; `MokunMotion` turns them into animations.",
    "enum MokunMotionTokens {"
  ];
  for (const s of steps) {
    const [x1, y1, x2, y2] = s.curve.map(swiftNum);
    lines.push(`    static let ${s.name}Duration: TimeInterval = ${swiftNum(s.durationMs / 1000)}`);
    lines.push(
      `    static let ${s.name}Curve = MokunBezier(x1: ${x1}, y1: ${y1}, x2: ${x2}, y2: ${y2})`
    );
  }
  for (const s of springs) {
    lines.push(`    static let ${s.name}SpringResponse: Double = ${swiftNum(s.response)}`);
    lines.push(`    static let ${s.name}SpringDamping: Double = ${swiftNum(s.damping)}`);
  }
  lines.push(`    static let pressScale: CGFloat = ${swiftNum(contract.springs.press.scale)}`);
  lines.push(`    static let appearRise: CGFloat = ${swiftNum(contract.appear.rise)}`);
  lines.push(
    `    static let aliveBreathPeriod: TimeInterval = ${swiftNum(contract.alive.breathPeriodS)}`
  );
  lines.push(`    static let aliveMinOpacity: Double = ${swiftNum(contract.alive.minOpacity)}`);
  lines.push(
    `    static let aliveCaretPeriod: TimeInterval = ${swiftNum(contract.alive.caretPeriodS)}`
  );
  lines.push("}", "");
  return lines.join("\n");
}

function kitOutput(contract) {
  const { out, in: arrive } = contract.slide;
  const curve = (c) => {
    const [x1, y1, x2, y2] = c.map(swiftNum);
    return `SlideMotionCurve(x1: ${x1}, y1: ${y1}, x2: ${x2}, y2: ${y2})`;
  };
  return [
    `// ${HEADER}`,
    "",
    "import CoreGraphics",
    "import Foundation",
    "",
    "/// A CSS cubic-bezier as `Animation.timingCurve` takes it.",
    "public struct SlideMotionCurve: Sendable {",
    "    public let x1: Double",
    "    public let y1: Double",
    "    public let x2: Double",
    "    public let y2: Double",
    "}",
    "",
    "/// The `slide` numbers of `contracts/motion.json`, shared by the Mac and the Companion.",
    "public enum SlideMotionTokens {",
    `    public static let outDuration: TimeInterval = ${swiftNum(out.durationMs / 1000)}`,
    `    public static let outCurve = ${curve(out.curve)}`,
    `    public static let lift: CGFloat = ${swiftNum(out.lift)}`,
    `    public static let outBlur: CGFloat = ${swiftNum(out.blur)}`,
    `    public static let inDuration: TimeInterval = ${swiftNum(arrive.durationMs / 1000)}`,
    `    public static let inDelay: TimeInterval = ${swiftNum(arrive.delayMs / 1000)}`,
    `    public static let inCurve = ${curve(arrive.curve)}`,
    `    public static let drop: CGFloat = ${swiftNum(arrive.drop)}`,
    `    public static let inBlur: CGFloat = ${swiftNum(arrive.blur)}`,
    "}",
    ""
  ].join("\n");
}

const kotlinFloat = (n) => `${Number.isInteger(n) ? `${n}.0` : num(n)}f`;

function kotlinOutput(contract) {
  const { steps, springs } = computeMotion(contract);
  const curve = (c) => c.map(kotlinFloat).join(", ");
  const { out, in: arrive } = contract.slide;
  const lines = [
    `// ${HEADER}`,
    "",
    "package app.mokun.design.tokens",
    "",
    "/** A timed step: length in ms and a CSS cubic-bezier (x1, y1, x2, y2). */",
    "public data class TimedStep(val durationMs: Int, val x1: Float, val y1: Float, val x2: Float, val y2: Float)",
    "",
    "/** A spring: SwiftUI response (s) and damping fraction; `stiffness` is the Compose value, (2π / response)². */",
    "public data class SpringTokens(val response: Float, val damping: Float, val stiffness: Float, val settleMs: Int)",
    "",
    "/** The slide of a line of text replaced in place; blur and offsets in dp. */",
    "public data class SlidePhase(val durationMs: Int, val delayMs: Int, val x1: Float, val y1: Float, val x2: Float, val y2: Float, val offset: Float, val blur: Float)",
    "",
    "/** The numbers of `contracts/motion.json`. */",
    "public object MotionTokens {"
  ];
  for (const s of steps) {
    const [x1, y1, x2, y2] = s.curve;
    lines.push(
      `    public val ${s.name}: TimedStep = TimedStep(${s.durationMs}, ${curve([x1, y1, x2, y2])})`
    );
  }
  for (const s of springs) {
    const stiffness = ((2 * Math.PI) / s.response) ** 2;
    lines.push(
      `    public val ${s.name}Spring: SpringTokens = SpringTokens(${kotlinFloat(s.response)}, ${kotlinFloat(s.damping)}, ${kotlinFloat(Number(stiffness.toFixed(3)))}, ${s.settleMs})`
    );
  }
  lines.push(
    `    public const val PressScale: Float = ${kotlinFloat(contract.springs.press.scale)}`
  );
  lines.push(`    public const val AppearRise: Float = ${kotlinFloat(contract.appear.rise)}`);
  lines.push(`    public val AppearStep: TimedStep = ${contract.appear.step}`);
  lines.push(`    public val SwapStep: TimedStep = ${contract.swap.step}`);
  lines.push(
    `    public const val AliveBreathPeriodS: Float = ${kotlinFloat(contract.alive.breathPeriodS)}`
  );
  lines.push(
    `    public const val AliveMinOpacity: Float = ${kotlinFloat(contract.alive.minOpacity)}`
  );
  lines.push(
    `    public const val AliveCaretPeriodS: Float = ${kotlinFloat(contract.alive.caretPeriodS)}`
  );
  lines.push(
    `    public val SlideOut: SlidePhase = SlidePhase(${out.durationMs}, 0, ${curve(out.curve)}, ${kotlinFloat(out.lift)}, ${kotlinFloat(out.blur)})`,
    `    public val SlideIn: SlidePhase = SlidePhase(${arrive.durationMs}, ${arrive.delayMs}, ${curve(arrive.curve)}, ${kotlinFloat(arrive.drop)}, ${kotlinFloat(arrive.blur)})`,
    "}",
    ""
  );
  return lines.join("\n");
}

function springEntry(s) {
  const fields = [`response: ${num(s.response)}`, `damping: ${num(s.damping)}`];
  if (s.scale !== undefined) fields.push(`scale: ${num(s.scale)}`);
  fields.push(`settleMs: ${s.settleMs}`, `easing:\n      "${linearEasing(s.points)}"`);
  return `  ${s.name}: {\n${fields.map((f) => `    ${f}`).join(",\n")}\n  }`;
}

function tsOutput(contract) {
  const { steps, springs } = computeMotion(contract);
  const lines = [`// ${HEADER}`, ""];
  lines.push(
    "/** Timed steps: length in ms and the CSS cubic-bezier control points. */",
    "export const MOTION_STEPS = {"
  );
  lines.push(
    steps
      .map(
        (s) =>
          `  ${s.name}: { durationMs: ${s.durationMs}, curve: [${s.curve.map(num).join(", ")}] as const }`
      )
      .join(",\n")
  );
  lines.push("} as const;", "");
  lines.push(
    "/** Springs: SwiftUI response / damping, the CSS `linear()` easing sampled from them and its settle time in ms. */"
  );
  lines.push("export const MOTION_SPRINGS = {");
  lines.push(springs.map(springEntry).join(",\n"));
  lines.push("} as const;", "");
  lines.push(
    `/** The entrance of an element on a quiet surface: opacity 0 to 1 and a rise in px over \`${contract.appear.step}\`. */`
  );
  lines.push(
    `export const MOTION_APPEAR = { step: "${contract.appear.step}", rise: ${num(contract.appear.rise)} } as const;`,
    ""
  );
  lines.push(`/** Content replaced in place cross-fades over \`${contract.swap.step}\`. */`);
  lines.push(`export const MOTION_SWAP = { step: "${contract.swap.step}" } as const;`, "");
  lines.push(
    "/** Live indicator breathing and caret blink, in seconds; opacity floor of the breath. */"
  );
  lines.push(
    `export const MOTION_ALIVE = { breathPeriodS: ${num(contract.alive.breathPeriodS)}, minOpacity: ${num(contract.alive.minOpacity)}, caretPeriodS: ${num(contract.alive.caretPeriodS)} } as const;`,
    ""
  );
  const { out, in: arrive } = contract.slide;
  lines.push(
    "/** A line of text replaced in place: the changed part leaves (lift and blur in px) and the new part arrives after `delayMs` (drop and blur in px). */"
  );
  lines.push(
    "export const MOTION_SLIDE = {",
    `  out: { durationMs: ${out.durationMs}, curve: [${out.curve.map(num).join(", ")}] as const, lift: ${num(out.lift)}, blur: ${num(out.blur)} },`,
    `  in: { durationMs: ${arrive.durationMs}, delayMs: ${arrive.delayMs}, curve: [${arrive.curve.map(num).join(", ")}] as const, drop: ${num(arrive.drop)}, blur: ${num(arrive.blur)} }`,
    "} as const;",
    ""
  );
  return lines.join("\n");
}

function cssOutput(contract) {
  const { steps, springs } = computeMotion(contract);
  const lines = [`/* ${HEADER} */`, "", ":root {"];
  for (const s of steps) lines.push(`  --mokun-ease-${s.name}: ${bezier(s.curve)};`);
  lines.push(`  --mokun-duration-zoom: ${num(contract.steps.zoom.durationMs / 1000)}s;`);
  for (const s of springs) {
    lines.push(`  --mokun-spring-${s.name}: ${linearEasing(s.points)};`);
    lines.push(`  --mokun-spring-${s.name}-duration: ${num(s.settleMs / 1000)}s;`);
  }
  lines.push(`  --mokun-press-scale: ${num(contract.springs.press.scale)};`);
  lines.push(`  --mokun-appear-rise: ${num(contract.appear.rise)}px;`);
  lines.push(`  --mokun-appear-duration: var(--mokun-duration-${contract.appear.step});`);
  lines.push(`  --mokun-appear-ease: var(--mokun-ease-${contract.appear.step});`);
  lines.push(`  --mokun-swap-duration: var(--mokun-duration-${contract.swap.step});`);
  lines.push(`  --mokun-swap-ease: var(--mokun-ease-${contract.swap.step});`);
  lines.push(`  --mokun-alive-breath: ${num(contract.alive.breathPeriodS)}s;`);
  lines.push(`  --mokun-alive-min-opacity: ${num(contract.alive.minOpacity)};`);
  lines.push(`  --mokun-alive-caret: ${num(contract.alive.caretPeriodS)}s;`);
  const { out, in: arrive } = contract.slide;
  lines.push(`  --mokun-slide-out-duration: ${num(out.durationMs / 1000)}s;`);
  lines.push(`  --mokun-slide-out-ease: ${bezier(out.curve)};`);
  lines.push(`  --mokun-slide-lift: ${num(out.lift)}px;`);
  lines.push(`  --mokun-slide-out-blur: ${num(out.blur)}px;`);
  lines.push(`  --mokun-slide-in-duration: ${num(arrive.durationMs / 1000)}s;`);
  lines.push(`  --mokun-slide-in-delay: ${num(arrive.delayMs / 1000)}s;`);
  lines.push(`  --mokun-slide-in-ease: ${bezier(arrive.curve)};`);
  lines.push(`  --mokun-slide-drop: ${num(arrive.drop)}px;`);
  lines.push(`  --mokun-slide-in-blur: ${num(arrive.blur)}px;`);
  lines.push("}", "");
  return lines.join("\n");
}

/** Relative output path -> file text. */
export function renderOutputs(contract = loadContract()) {
  const outputs = new Map();
  outputs.set(SWIFT_OUT, swiftOutput(contract));
  outputs.set(TS_OUT, tsOutput(contract));
  outputs.set(CSS_OUT, cssOutput(contract));
  outputs.set(KIT_OUT, kitOutput(contract));
  outputs.set(KOTLIN_OUT, kotlinOutput(contract));
  return { outputs };
}

export function writeOutputs() {
  const { outputs } = renderOutputs();
  for (const [rel, text] of outputs) {
    const file = path.join(REPO_ROOT, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return outputs.size;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(`motion: wrote ${writeOutputs()} files`);
}
