// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignEdit } from "../../app/use-design-edit.js";
import { fakeDesignEdit } from "../../test/design-edit-fake.js";
import { DesignSelectBar, type DesignSelectBarProps } from "./DesignSelectBar.js";

const anchor = {
  selector: "h1",
  label: "Heading · “Ride Vienna”",
  rect: { x: 40, y: 120, width: 200, height: 40 },
  viewport: { width: 800, height: 600 }
};
const heading = {
  anchor,
  text: "Ride Vienna",
  style: { "font-size": "32px", "font-weight": "700", color: "rgb(0, 0, 0)", "text-align": "left" }
};
const box = { anchor, style: { "background-color": "rgb(255, 0, 0)" } };

function renderBar(edit: DesignEdit, over: Partial<DesignSelectBarProps> = {}) {
  const props: DesignSelectBarProps = {
    mode: "light",
    placement: {
      rect: anchor.rect,
      viewport: anchor.viewport,
      fitted: { left: 0, top: 0, width: 800, height: 600 }
    },
    selection: { id: 1, target: heading, element: {}, elements: [{}] },
    edit,
    comment: { add: vi.fn(async () => true), askFiled: vi.fn(async () => true), error: null },
    quickEdit: vi.fn(async (): Promise<string | null> => null),
    onClose: vi.fn(),
    ...over
  };
  render(<DesignSelectBar {...props} />);
  return props;
}

const picture = {
  anchor: { ...anchor, selector: "figure img", label: "Image · “Station”" },
  style: {},
  image: { selector: "figure img", src: "images/station.jpg", alt: "A station", objectFit: "cover" }
};
const imageControls = () => ({ replace: vi.fn(), setAlt: vi.fn(), busy: false });

describe("DesignSelectBar on an image", () => {
  const renderPicture = (edit = fakeDesignEdit({ target: picture })) => {
    const image = imageControls();
    renderBar(edit, {
      selection: { id: 1, target: picture, element: {}, elements: [{}] },
      image
    });
    return { edit, image };
  };

  it("leads with Replace (icon and word), the fit and the alt text, and keeps the sentence field and Comment", () => {
    renderPicture();
    const replace = screen.getByRole("button", { name: "Replace" });
    expect(replace.textContent).toContain("Replace");
    expect(screen.getByRole("button", { name: "Picture fit" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Alt text" })).toBeTruthy();
    expect(screen.getByLabelText("Mokun: what should change?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Comment" })).toBeTruthy();
    expect(screen.queryByLabelText("Font size")).toBeNull();
    expect(screen.queryByRole("button", { name: "Corner radius" })).toBeNull();
  });

  it("hands a chosen picture to Replace and nothing when the choice is empty", () => {
    const { image } = renderPicture();
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toContain("image/avif");
    expect(input.accept).not.toContain("svg");
    const file = new File(["x"], "new.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(image.replace).toHaveBeenCalledWith(file);
    fireEvent.change(input, { target: { files: [] } });
    expect(image.replace).toHaveBeenCalledTimes(1);
  });

  it("marks the fit in force and writes Fill as cover and Fit as contain through the edit", () => {
    const edit = fakeDesignEdit({ target: picture });
    renderPicture(edit);
    fireEvent.click(screen.getByRole("button", { name: "Picture fit" }));
    expect(screen.getByRole("menuitemradio", { name: "Fill" }).getAttribute("aria-checked")).toBe(
      "true"
    );
    expect(screen.getByRole("menuitemradio", { name: "Fit" }).getAttribute("aria-checked")).toBe(
      "false"
    );
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Fit" }));
    expect(edit.setStyle).toHaveBeenLastCalledWith("object-fit", "contain");
  });

  it("reads a fit the user already changed in the edit, not the page's first value", () => {
    const edit = fakeDesignEdit({
      target: picture,
      styleValue: (name) => (name === "object-fit" ? "contain" : "")
    });
    renderPicture(edit);
    fireEvent.click(screen.getByRole("button", { name: "Picture fit" }));
    expect(screen.getByRole("menuitemradio", { name: "Fit" }).getAttribute("aria-checked")).toBe(
      "true"
    );
  });

  it("opens the alt text from the page's own text, saves it with Enter and closes", () => {
    const { image } = renderPicture();
    fireEvent.click(screen.getByRole("button", { name: "Alt text" }));
    const field = screen.getByLabelText("Describe the picture for screen readers");
    expect((field as HTMLInputElement).value).toBe("A station");
    fireEvent.change(field, { target: { value: "  Vienna Hauptbahnhof " } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(image.setAlt).toHaveBeenCalledWith("Vienna Hauptbahnhof");
    expect(screen.queryByLabelText("Describe the picture for screen readers")).toBeNull();
  });

  it("saves an empty alt text: the picture is decorative", () => {
    const { image } = renderPicture();
    fireEvent.click(screen.getByRole("button", { name: "Alt text" }));
    const field = screen.getByLabelText("Describe the picture for screen readers");
    fireEvent.change(field, { target: { value: "" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(image.setAlt).toHaveBeenCalledWith("");
  });

  it("keeps only the fit where the page's markup cannot be written (no image controls)", () => {
    const edit = fakeDesignEdit({ target: picture });
    renderBar(edit, { selection: { id: 1, target: picture, element: {}, elements: [{}] } });
    expect(screen.queryByRole("button", { name: "Replace" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Alt text" })).toBeNull();
    expect(screen.getByRole("button", { name: "Picture fit" })).toBeTruthy();
  });

  it("stays mounted but out of sight while Mokun changes the element, so the sentence is kept", () => {
    const props = renderBar(fakeDesignEdit({ target: heading }), { hidden: true });
    expect(props.quickEdit).not.toHaveBeenCalled();
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(screen.getByRole("toolbar", { hidden: true }).style.visibility).toBe("hidden");
  });
});

describe("DesignSelectBar", () => {
  it("gives a text its size, Bold, color and alignment, and no Apply or Cancel", () => {
    renderBar(fakeDesignEdit({ target: heading }));
    expect(screen.getByRole("toolbar", { name: /Selected: Heading/ })).toBeTruthy();
    expect(screen.getByLabelText("Font size")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bold" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Color" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Alignment" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Apply|Cancel|Keep|Revert/ })).toBeNull();
  });

  it("gives any other element its background color, corner radius and padding", () => {
    renderBar(fakeDesignEdit({ target: box }), {
      selection: { id: 1, target: box, element: {}, elements: [{}] }
    });
    expect(screen.queryByLabelText("Font size")).toBeNull();
    expect(screen.queryByRole("button", { name: "Bold" })).toBeNull();
    expect(screen.getByRole("button", { name: "Color" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Corner radius" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Inner spacing" })).toBeTruthy();
  });

  it("writes a corner radius from its popover", () => {
    const edit = fakeDesignEdit({ target: box });
    renderBar(edit, { selection: { id: 1, target: box, element: {}, elements: [{}] } });
    fireEvent.click(screen.getByRole("button", { name: "Corner radius" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Corner radius" }), {
      target: { value: "12" }
    });
    expect(edit.setStyle).toHaveBeenLastCalledWith("border-radius", "12px");
  });

  it("steps the size and toggles Bold through the edit", () => {
    const edit = fakeDesignEdit({ target: heading });
    renderBar(edit);
    fireEvent.click(screen.getByRole("button", { name: "Larger" }));
    expect(edit.setStyle).toHaveBeenLastCalledWith("font-size", "33px");
    fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(edit.setStyle).toHaveBeenLastCalledWith("font-weight", "400");
  });

  it("opens the color popover with the swatches and Everywhere/Only here", () => {
    renderBar(
      fakeDesignEdit({
        target: heading,
        tokens: [{ name: "--accent", value: "#d9480f", kind: "color" }]
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Color" }));
    expect(screen.getByRole("radio", { name: "accent" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Everywhere" })).toBeTruthy();
  });

  it("orders grips, the sentence field and Comment, and has no overflow menu", () => {
    renderBar(fakeDesignEdit({ target: heading }));
    const bar = screen.getByRole("toolbar");
    const order = [
      screen.getByRole("button", { name: "Color" }),
      screen.getByLabelText("Mokun: what should change?"),
      screen.getByRole("button", { name: "Comment" })
    ];
    for (let index = 1; index < order.length; index += 1) {
      expect(
        order[index - 1]!.compareDocumentPosition(order[index]!) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
    expect(bar.textContent).toContain("Comment");
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    expect(screen.queryByText("Add to message")).toBeNull();
  });

  it("sends the quick-edit sentence with Enter and clears it with Escape", async () => {
    const props = renderBar(fakeDesignEdit({ target: heading }));
    const field = screen.getByLabelText("Mokun: what should change?") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "more air" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(field.value).toBe("");
    fireEvent.change(field, { target: { value: "more air" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(props.quickEdit).toHaveBeenCalledWith("more air"));
  });

  it("asks Mokun from the comment popover with Enter, then closes", async () => {
    const props = renderBar(fakeDesignEdit({ target: heading }));
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    const field = screen.getByLabelText("Comment text");
    fireEvent.change(field, { target: { value: "Shorter" } });
    expect(screen.getByRole("button", { name: "Ask Mokun to change" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save as note" })).toBeTruthy();
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(props.comment.add).toHaveBeenCalledWith("Shorter"));
    await waitFor(() => expect(props.comment.askFiled).toHaveBeenCalled());
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
  });

  it("says how to type under a text that is picked, and not while it is typed into", () => {
    renderBar(fakeDesignEdit({ target: heading }));
    expect(screen.getByText("Double-click to edit the text")).toBeTruthy();
  });

  it("hides the typing hint while typing and on a box", () => {
    renderBar(fakeDesignEdit({ target: heading, typing: true }));
    expect(screen.queryByText("Double-click to edit the text")).toBeNull();
  });

  it("offers no typing hint for a box", () => {
    renderBar(fakeDesignEdit({ target: box }), {
      selection: { id: 1, target: box, element: {}, elements: [{}] }
    });
    expect(screen.queryByText("Double-click to edit the text")).toBeNull();
  });
});
