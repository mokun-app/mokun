import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MOTION_ALIVE, MOTION_SPRINGS, MOTION_STEPS } from "./motion.generated";
import { motion, motionDuration, motionNamed } from "./tokens";

const THEME = path.dirname(new URL(import.meta.url).pathname);
const CONTRACT = JSON.parse(
  readFileSync(path.resolve(THEME, "../../../../../contracts/motion.json"), "utf8")
);

describe("motion tokens", () => {
  it("keeps the timed roles on the contract's durations", () => {
    for (const role of ["quick", "standard", "fade"] as const) {
      expect(motionDuration[role]).toBe(CONTRACT.steps[role].durationMs);
      expect(motion[role].startsWith(`${CONTRACT.steps[role].durationMs}ms `)).toBe(true);
    }
  });

  it("mirrors the contract's quick, standard and fade durations as the CSS variables in globals.css", () => {
    const css = readFileSync(path.join(THEME, "globals.css"), "utf8");
    for (const role of ["quick", "standard", "fade"] as const) {
      expect(css).toContain(`--mokun-duration-${role}: ${MOTION_STEPS[role].durationMs}ms;`);
    }
  });

  it("gives the springs a settle time and an easing that starts at 0 and ends at 1", () => {
    for (const spring of [MOTION_SPRINGS.press, MOTION_SPRINGS.send]) {
      expect(spring.easing.startsWith("linear(0,")).toBe(true);
      expect(spring.easing.endsWith(", 1)")).toBe(true);
      expect(spring.settleMs).toBeGreaterThan(spring.response * 1000);
    }
    expect(motionNamed.press.transition).toContain(`${MOTION_SPRINGS.press.settleMs}ms linear(`);
    expect(motionNamed.press.scale).toBe(CONTRACT.springs.press.scale);
  });

  it("carries appear, swap and alive from the contract", () => {
    expect(motionNamed.appear.rise).toBe(CONTRACT.appear.rise);
    expect(motionNamed.appear.durationMs).toBe(motionDuration.quick);
    expect(motionNamed.swap.durationMs).toBe(motionDuration.quick);
    expect(MOTION_ALIVE).toEqual(CONTRACT.alive);
  });

  describe("shared patterns in CSS", () => {
    const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");
    const motionCss = strip(readFileSync(path.join(THEME, "motion.css"), "utf8"));
    const globalsCss = strip(readFileSync(path.join(THEME, "globals.css"), "utf8"));
    const rules = (css: string): Array<[string, string]> =>
      [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => [m[1]!.trim(), m[2]!.trim()]);
    const PRESSABLE = [
      ".cx-btn-primary",
      ".cx-btn-secondary",
      ".cx-btn-icon",
      ".cx-btn-danger-icon",
      ".cx-press",
      ".cx-chip",
      ".cx-composer-ctl",
      ".cx-chrome-btn",
      ".cx-picker-row",
      ".cx-launch-tile",
      "button.cx-rail-line"
    ];

    it("is loaded from globals.css, so every entry point gets the variables", () => {
      expect(globalsCss).toContain('@import "./motion.generated.css";');
      expect(globalsCss).toContain('@import "./motion.css";');
    });

    it("scales every pressable on the press spring while :active, from one transition term", () => {
      const pressed = rules(motionCss).find(
        ([, body]) => body === "scale: var(--mokun-press-scale);"
      );
      expect(pressed).toBeDefined();
      const selectors = pressed![0].split(",").map((sel) => sel.trim());
      for (const cls of PRESSABLE) expect(selectors).toContain(`${cls}:active:not(:disabled)`);
      expect(motionCss).toContain(
        "--cx-press-transition: scale var(--mokun-spring-press-duration) var(--mokun-spring-press);"
      );
      // Each pressable names the term in its own transition list; a list without it would drop the spring.
      for (const cls of PRESSABLE) {
        const lists = [...rules(globalsCss), ...rules(motionCss)].filter(
          ([sel, body]) =>
            sel.split(",").some((one) => one.trim() === cls) && /\btransition:/.test(body)
        );
        expect(lists.length, cls).toBeGreaterThan(0);
        expect(
          lists.some(([, body]) => body.includes("var(--cx-press-transition)")),
          cls
        ).toBe(true);
      }
    });

    it("carries the appear, send and swap patterns on the contract's variables", () => {
      const css = motionCss.replace(/\s+/g, " ");
      expect(css).toContain(
        ".cx-row-in { animation: cx-appear var(--mokun-appear-duration) var(--mokun-appear-ease) backwards; }"
      );
      expect(css).toContain("translateY(var(--mokun-appear-rise))");
      expect(css).toContain("animation-timing-function: var(--mokun-spring-send);");
      expect(css).toContain("var(--mokun-swap-duration) var(--mokun-swap-ease)");
      expect(css).toContain("animation: cx-breathe-dot var(--mokun-alive-breath)");
      expect(css).toContain("opacity: var(--mokun-alive-min-opacity);");
      expect(css).toContain("animation: cx-agent-blink var(--mokun-alive-caret)");
    });

    it("leaves no second definition of what motion.css owns", () => {
      const owned = [".cx-row-in", ".cx-fade-in", ".cx-xfade-in", ".cx-agent-blink"];
      for (const cls of owned) {
        const twin = rules(globalsCss).filter(
          ([sel, body]) =>
            sel.split(",").some((one) => one.trim() === cls) && /animation:/.test(body)
        );
        expect(twin, cls).toEqual([]);
      }
      expect(globalsCss).not.toContain("@keyframes cx-breathe-dot");
    });

    it("takes the press scale and the entrances away under reduced motion", () => {
      const reduced = motionCss.slice(motionCss.indexOf("@media (prefers-reduced-motion: reduce)"));
      for (const cls of PRESSABLE) expect(reduced).toContain(cls);
      expect(reduced).toContain("scale: none;");
      for (const cls of [".cx-row-in", ".cx-fade-in", ".cx-xfade-in"]) {
        expect(reduced).toContain(cls);
      }
      expect(reduced).toContain("animation: none !important;");
    });
  });
});
