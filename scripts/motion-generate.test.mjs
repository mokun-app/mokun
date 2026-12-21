import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  REPO_ROOT,
  SETTLE_BAND,
  SPRING_SAMPLES,
  computeMotion,
  loadContract,
  renderOutputs,
  springPosition,
  springSamples,
  springSettleSeconds
} from "./design/generate-motion.mjs";

const contract = loadContract();
const { outputs } = renderOutputs(contract);
const read = (rel) => outputs.get(rel);
const find = (suffix) => [...outputs.keys()].find((rel) => rel.endsWith(suffix));

describe("motion generator output", () => {
  it("is fresh — run `npm run motion:generate` after editing contracts/motion.json", () => {
    for (const [rel, text] of outputs) {
      const file = path.join(REPO_ROOT, rel);
      expect(existsSync(file), `${rel} is missing: run npm run motion:generate`).toBe(true);
      expect(
        readFileSync(file, "utf8") === text,
        `${rel} is stale: run npm run motion:generate`
      ).toBe(true);
    }
  });

  it("registers the Swift file in the Xcode project", () => {
    const pbx = readFileSync(
      path.join(REPO_ROOT, "packages/swift-gui/Mokun.xcodeproj/project.pbxproj"),
      "utf8"
    );
    expect(pbx).toContain("App/MokunMotion+Tokens.generated.swift in Sources");
  });

  it("carries the same numbers in Swift, TypeScript and CSS", () => {
    const swift = read(find("MokunMotion+Tokens.generated.swift"));
    const ts = read(find("motion.generated.ts"));
    const css = read(find("motion.generated.css"));
    for (const [name, step] of Object.entries(contract.steps)) {
      expect(swift).toContain(
        `static let ${name}Duration: TimeInterval = ${step.durationMs / 1000}`
      );
      const [x1, y1, x2, y2] = step.curve;
      expect(swift).toContain(
        `${name}Curve = MokunBezier(x1: ${x1}, y1: ${y1}, x2: ${x2}, y2: ${y2})`
      );
      expect(ts).toContain(
        `${name}: { durationMs: ${step.durationMs}, curve: [${step.curve.join(", ")}]`
      );
      expect(css).toContain(`--mokun-ease-${name}: cubic-bezier(${step.curve.join(", ")});`);
    }
    for (const [name, spring] of Object.entries(contract.springs)) {
      expect(swift).toContain(`${name}SpringResponse: Double = ${spring.response}`);
      expect(swift).toContain(`${name}SpringDamping: Double = ${spring.damping}`);
      expect(ts).toContain(`response: ${spring.response},\n    damping: ${spring.damping},`);
    }
    expect(swift).toContain(`pressScale: CGFloat = ${contract.springs.press.scale}`);
    expect(ts).toContain(`scale: ${contract.springs.press.scale}`);
    expect(css).toContain(`--mokun-press-scale: ${contract.springs.press.scale};`);
    expect(swift).toContain(`appearRise: CGFloat = ${contract.appear.rise}`);
    expect(css).toContain(`--mokun-appear-rise: ${contract.appear.rise}px;`);
    expect(swift).toContain(`aliveBreathPeriod: TimeInterval = ${contract.alive.breathPeriodS}`);
    expect(swift).toContain(`aliveCaretPeriod: TimeInterval = ${contract.alive.caretPeriodS}`);
    expect(css).toContain(`--mokun-alive-breath: ${contract.alive.breathPeriodS}s;`);
    expect(css).toContain(`--mokun-alive-min-opacity: ${contract.alive.minOpacity};`);
  });

  it("carries the same numbers in Kotlin", () => {
    const kotlin = read(find("MotionTokens.generated.kt"));
    const f = (n) => `${Number.isInteger(n) ? `${n}.0` : n}f`;
    for (const [name, step] of Object.entries(contract.steps)) {
      expect(kotlin).toContain(
        `val ${name}: TimedStep = TimedStep(${step.durationMs}, ${step.curve.map(f).join(", ")})`
      );
    }
    for (const { name, response, damping, settleMs } of computeMotion(contract).springs) {
      const stiffness = Number(((2 * Math.PI) / response) ** 2).toFixed(3);
      expect(kotlin).toContain(
        `val ${name}Spring: SpringTokens = SpringTokens(${f(response)}, ${f(damping)}, ${f(Number(stiffness))}, ${settleMs})`
      );
    }
    expect(kotlin).toContain(`PressScale: Float = ${f(contract.springs.press.scale)}`);
    expect(kotlin).toContain(`AppearStep: TimedStep = ${contract.appear.step}`);
    expect(kotlin).toContain(`AliveBreathPeriodS: Float = ${f(contract.alive.breathPeriodS)}`);
    expect(kotlin).toContain(
      `${contract.slide.in.delayMs}, ${contract.slide.in.curve.map(f).join(", ")}`
    );
  });

  it("keeps today's step values", () => {
    expect(
      Object.fromEntries(Object.entries(contract.steps).map(([k, v]) => [k, v.durationMs]))
    ).toEqual({ quick: 120, standard: 180, fade: 350, zoom: 280 });
  });

  it("writes each spring as a linear() easing that starts at 0 and ends at 1", () => {
    const css = read(find("motion.generated.css"));
    for (const { name, settleMs, points } of computeMotion(contract).springs) {
      expect(points).toHaveLength(SPRING_SAMPLES + 1);
      expect(points[0]).toBe(0);
      expect(points.at(-1)).toBe(1);
      expect(points.every(Number.isFinite)).toBe(true);
      expect(css).toContain(`--mokun-spring-${name}: linear(${points.join(", ")});`);
      expect(css).toContain(`--mokun-spring-${name}-duration: ${settleMs / 1000}s;`);
    }
  });
});

describe("spring sampler", () => {
  const cases = [
    [0.22, 0.7],
    [0.34, 0.82],
    [0.5, 0.5],
    [0.3, 1],
    [0.3, 1.4]
  ];

  it("starts at 0 at rest", () => {
    for (const [response, damping] of cases) {
      expect(springPosition(response, damping, 0)).toBeCloseTo(0, 12);
      expect(springPosition(response, damping, 1e-4)).toBeLessThan(0.01);
    }
  });

  it("stays within the settle band from the stated duration on", () => {
    for (const [response, damping] of cases) {
      const settle = springSettleSeconds(response, damping);
      for (let t = settle; t <= settle * 3; t += settle / 50) {
        expect(Math.abs(springPosition(response, damping, t) - 1)).toBeLessThanOrEqual(SETTLE_BAND);
      }
    }
  });

  it("overshoots when under-damped and never when critically or over-damped", () => {
    const peak = (r, d) => Math.max(...springSamples(r, d, 400));
    expect(peak(0.22, 0.7)).toBeGreaterThan(1.02);
    expect(peak(0.3, 1)).toBeLessThanOrEqual(1);
    expect(peak(0.3, 1.4)).toBeLessThanOrEqual(1);
    const rising = springSamples(0.3, 1);
    for (let i = 1; i < rising.length; i += 1)
      expect(rising[i]).toBeGreaterThanOrEqual(rising[i - 1]);
  });

  it("oscillates once per response period when undamped-ish", () => {
    // First zero crossing of the error of a light spring falls near a quarter of the damped period.
    const response = 0.4;
    const damping = 0.05;
    const quarter = response / 4;
    expect(springPosition(response, damping, quarter)).toBeGreaterThan(0.95);
    expect(springPosition(response, damping, response / 2)).toBeGreaterThan(1.8);
  });
});
