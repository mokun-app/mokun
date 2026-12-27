// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Reveal } from "./Reveal.js";

afterEach(cleanup);

describe("Reveal", () => {
  it("is as wide as its box, however long a line inside it is", () => {
    const { container } = render(
      <Reveal open>
        <span style={{ whiteSpace: "nowrap" }}>Couldn’t finish the command</span>
      </Reveal>
    );
    const root = container.querySelector<HTMLElement>(".cx-reveal");
    expect(root?.style.gridTemplateColumns).toBe("minmax(0px, 1fr)");
  });
});
