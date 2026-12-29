// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { JSX } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DesignPreviewPage } from "../domain/design-catalog.js";
import { useBlendConfirm, type BlendConfirmInput } from "./use-design-blend-confirm.js";

const page = (name: string): DesignPreviewPage => ({
  sessionId: "s1",
  ref: `artifacts/flyer/${name}.html`,
  absolutePath: `/x/${name}.html`,
  title: name,
  modifiedAt: 1
});

const shown = page("Calm");
const other = page("Bold");

function input(): BlendConfirmInput {
  return {
    theme: "light",
    selected: shown,
    shownTarget: shown,
    previews: { pageById: () => other, followNewest: vi.fn() },
    actions: { request: vi.fn() }
  };
}

function Picker(props: BlendConfirmInput): JSX.Element {
  const blend = useBlendConfirm(props);
  return (
    <>
      <button type="button" onClick={() => blend.choose("s1/artifacts/flyer/Bold.html")}>
        pick
      </button>
      {blend.dialog}
    </>
  );
}

afterEach(cleanup);

describe("combining two pages", () => {
  it("asks first and starts the run only on Combine", () => {
    const props = input();
    render(<Picker {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "pick" }));
    expect(props.actions.request).not.toHaveBeenCalled();
    expect(
      screen.getByText("Mokun makes a new page out of “Calm” and “Bold”. Both stay as they are.")
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Combine" }));
    expect(props.actions.request).toHaveBeenCalledWith("blend", shown, {
      sessionId: "s1",
      ref: other.ref
    });
    expect(props.previews.followNewest).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("does nothing on Cancel", () => {
    const props = input();
    render(<Picker {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "pick" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(props.actions.request).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("drops the question when the preview moves to another page", () => {
    const props = input();
    const view = render(<Picker {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "pick" }));
    view.rerender(<Picker {...props} selected={other} shownTarget={other} />);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
