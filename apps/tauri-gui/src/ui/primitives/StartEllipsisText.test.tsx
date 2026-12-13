// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StartEllipsisText } from "./StartEllipsisText.js";

describe("StartEllipsisText", () => {
  it("clips at the start in a right-to-left box and isolates the text's own direction", () => {
    const { container } = render(
      <StartEllipsisText title="/a/b/c.ts" style={{ flex: 1 }}>
        /a/b/c.ts
      </StartEllipsisText>
    );
    const box = container.firstElementChild as HTMLElement;
    expect(box.style.direction).toBe("rtl");
    expect(box.style.textOverflow).toBe("ellipsis");
    expect(box.style.flexGrow).toBe("1");
    expect(box.title).toBe("/a/b/c.ts");
    expect(box.querySelector("bdi")?.textContent).toBe("/a/b/c.ts");
  });
});
