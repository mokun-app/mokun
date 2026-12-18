// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState, type JSX } from "react";
import { SurfaceTransition } from "./SurfaceTransition.js";
import { surfaceTransitionKey, type SurfaceTransitionFacts } from "./surface-transition-key.js";
import { motion } from "../../ui/theme/tokens.js";

const BASE: SurfaceTransitionFacts = {
  surface: "chat",
  codeWorkspaceRoot: "/repo/a",
  chatProjectRoot: "/projects/one",
  designProjectId: null
};
const key = (facts: Partial<SurfaceTransitionFacts>): string =>
  surfaceTransitionKey({ ...BASE, ...facts });

describe("surfaceTransitionKey", () => {
  it("makes every tab its own surface", () => {
    expect(key({ surface: "code" })).not.toBe(key({ surface: "chat" }));
    expect(key({ surface: "chat" })).not.toBe(key({ surface: "design" }));
    expect(key({ surface: "code" })).not.toBe(key({ surface: "design" }));
  });

  it("counts a project switch inside a tab as a new surface", () => {
    expect(key({ chatProjectRoot: "/projects/one" })).not.toBe(
      key({ chatProjectRoot: "/projects/two" })
    );
    expect(key({ surface: "code", codeWorkspaceRoot: "/repo/a" })).not.toBe(
      key({ surface: "code", codeWorkspaceRoot: "/repo/b" })
    );
    // Design start page ↔ an open project ↔ another project.
    expect(key({ surface: "design" })).not.toBe(key({ surface: "design", designProjectId: "d1" }));
    expect(key({ surface: "design", designProjectId: "d1" })).not.toBe(
      key({ surface: "design", designProjectId: "d2" })
    );
  });

  it("ignores the other tabs' facts", () => {
    expect(key({ surface: "code", chatProjectRoot: "/x", designProjectId: "d1" })).toBe(
      key({ surface: "code", chatProjectRoot: "/y", designProjectId: null })
    );
    expect(key({ codeWorkspaceRoot: "/repo/a", designProjectId: "d1" })).toBe(
      key({ codeWorkspaceRoot: "/repo/b", designProjectId: null })
    );
    expect(
      key({
        surface: "design",
        designProjectId: "d1",
        codeWorkspaceRoot: "/a",
        chatProjectRoot: "/x"
      })
    ).toBe(
      key({
        surface: "design",
        designProjectId: "d1",
        codeWorkspaceRoot: "/b",
        chatProjectRoot: "/y"
      })
    );
  });

  it("counts a page in place of the tab as a new surface", () => {
    expect(key({ page: "projects" })).not.toBe(key({}));
    expect(key({ page: null })).toBe(key({}));
  });
});

describe("SurfaceTransition", () => {
  afterEach(() => vi.unstubAllGlobals());

  const mounts: number[] = [];
  function Child({ message }: { message: number }): JSX.Element {
    useState(() => mounts.push(message));
    return <p>{message}</p>;
  }
  const view = (transitionKey: string, message: number): JSX.Element => (
    <SurfaceTransition transitionKey={transitionKey}>
      <Child message={message} />
    </SurfaceTransition>
  );

  it("plays the entrance only when the key changes and never remounts children", () => {
    mounts.length = 0;
    const { container, rerender } = render(view("a", 0));
    const wrapper = container.querySelector<HTMLElement>("[data-surface-transition]")!;
    expect(wrapper.style.animation).toBe("");

    // New messages / streaming re-render with the same key: no entrance.
    rerender(view("a", 1));
    expect(wrapper.style.animation).toBe("");

    rerender(view("b", 2));
    expect(wrapper.style.animation).toContain("cx-surface-in");
    expect(wrapper.style.animation).toContain(motion.standard);
    expect(mounts).toEqual([0]);
    expect(container.querySelector("p")?.textContent).toBe("2");
  });

  it("skips the entrance under reduced motion", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") }));
    const { container, rerender } = render(view("a", 0));
    rerender(view("b", 0));
    const wrapper = container.querySelector<HTMLElement>("[data-surface-transition]")!;
    expect(wrapper.style.animation).toBe("");
  });
});
