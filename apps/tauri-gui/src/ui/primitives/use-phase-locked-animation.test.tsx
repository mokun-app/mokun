import { render } from "@testing-library/react";
import type { JSX } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePhaseLockedAnimation } from "./use-phase-locked-animation.js";

function Dot({ pulsing }: { pulsing: boolean }): JSX.Element {
  const ref = usePhaseLockedAnimation<HTMLSpanElement>(pulsing);
  return <span ref={ref} data-pulsing={pulsing} />;
}

/** jsdom has no Web Animations; each element plays one animation started "now". */
function stubAnimations(): Array<{ startTime: number | null }> {
  const started: Array<{ startTime: number | null }> = [];
  Object.defineProperty(Element.prototype, "getAnimations", {
    configurable: true,
    value: vi.fn(() => {
      const animation = { startTime: performance.now() + started.length + 1 };
      started.push(animation);
      return [animation];
    })
  });
  return started;
}

describe("usePhaseLockedAnimation", () => {
  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, "getAnimations");
  });

  it("starts every pulsing element's animation at the shared timeline origin", () => {
    const started = stubAnimations();
    render(<Dot pulsing />);
    render(<Dot pulsing />);
    expect(started.map((animation) => animation.startTime)).toEqual([0, 0]);
  });

  it("locks again when the browser restarts the animation", () => {
    const started = stubAnimations();
    const { container } = render(<Dot pulsing />);
    container.firstElementChild?.dispatchEvent(new Event("animationstart"));
    expect(started.map((animation) => animation.startTime)).toEqual([0, 0]);
  });

  it("leaves a still dot alone", () => {
    const started = stubAnimations();
    render(<Dot pulsing={false} />);
    expect(started).toEqual([]);
  });

  it("does nothing where the platform has no Web Animations", () => {
    expect(() => render(<Dot pulsing />)).not.toThrow();
  });
});
