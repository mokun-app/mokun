// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignEdit } from "../../app/use-design-edit.js";
import { fontSizeFromText, type DesignEditTargetView } from "../../domain/design-edit.js";
import { DesignEditView } from "./DesignEditView.js";
import { fakeDesignEdit } from "../../test/design-edit-fake.js";

const anchor = {
  selector: "h1",
  label: "Heading",
  rect: { x: 0, y: 0, width: 10, height: 10 },
  viewport: { width: 100, height: 100 }
};
const heading: DesignEditTargetView = {
  anchor,
  text: "Roadmap",
  style: { "font-size": "32px", "font-weight": "700", padding: "0px" }
};
const image: DesignEditTargetView = { anchor, style: { padding: "0px" } };

const colorTokens = [
  { name: "--accent", value: "#d9480f", kind: "color" as const },
  { name: "--ink", value: "#111111", kind: "color" as const },
  { name: "--radius", value: "8px", kind: "length" as const }
];

function editing(overrides: Partial<DesignEdit> = {}): DesignEdit {
  const target = overrides.target ?? heading;
  return fakeDesignEdit({ target, tokens: colorTokens, ...overrides });
}

function view(edit: DesignEdit): void {
  render(<DesignEditView mode="light" edit={edit} />);
}

describe("an image's sections", () => {
  const picture: DesignEditTargetView = {
    anchor,
    style: { padding: "0px" },
    image: { selector: "img", src: "a.png", objectFit: "fill" }
  };

  it("shows Image first, then Spacing, Corners and More options, with no Text and no Color", () => {
    const image = { replace: vi.fn(), setAlt: vi.fn(), busy: false };
    render(<DesignEditView mode="light" edit={editing({ target: picture })} image={image} />);
    const sections = screen.getAllByRole("region").map((node) => node.getAttribute("aria-label"));
    expect(sections).toEqual(["Image", "Spacing", "Corners", "More options"]);
    expect(screen.getByRole("button", { name: "Replace" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Picture fit" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Alt text" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Text" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Color" })).toBeNull();
    expect(screen.getByText("More options")).toBeTruthy();
  });
});

describe("font size field", () => {
  it("reads only sizes in range", () => {
    expect(fontSizeFromText("24")).toBe(24);
    for (const text of ["", " ", "2", "0", "201", "abc"]) expect(fontSizeFromText(text)).toBeNull();
  });

  it("never sends a cleared or half-typed size to the page, and shows the size in force on leaving", () => {
    const edit = editing();
    view(edit);
    const field = screen.getByLabelText("Font size") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "" } });
    fireEvent.change(field, { target: { value: "2" } });
    expect(edit.setStyle).not.toHaveBeenCalled();
    expect(field.value).toBe("2");
    fireEvent.change(field, { target: { value: "24" } });
    expect(edit.setStyle).toHaveBeenCalledWith("font-size", "24px");
    fireEvent.blur(field);
    expect(field.value).toBe("32");
  });

  it("steps the size with − and +", () => {
    const edit = editing();
    view(edit);
    fireEvent.click(screen.getByRole("button", { name: "Smaller" }));
    expect(edit.setStyle).toHaveBeenLastCalledWith("font-size", "31px");
    fireEvent.click(screen.getByRole("button", { name: "Larger" }));
    expect(edit.setStyle).toHaveBeenLastCalledWith("font-size", "33px");
  });
});

describe("fields by element kind", () => {
  it("gives an element with text every control: size, Bold, color, alignment, box fields", () => {
    view(editing());
    expect(screen.getByLabelText("Font size")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bold" })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Which color" })).toBeTruthy();
    expect(screen.getByText("Type the text right in the page.")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "Alignment" })).toBeTruthy();
    expect(screen.getByLabelText("Inner spacing")).toBeTruthy();
    expect(screen.queryByLabelText("Gap")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.getByLabelText("Gap")).toBeTruthy();
  });

  it("gives an element with only inline runs the text controls too", () => {
    view(editing({ target: { anchor, runs: ["Ship ", "fast"], style: {} } }));
    expect(screen.getByLabelText("Font size")).toBeTruthy();
  });

  it("gives an element without text its background and box fields only", () => {
    view(editing({ target: image }));
    expect(screen.queryByLabelText("Font size")).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Which color" })).toBeNull();
    expect(screen.getByRole("region", { name: "Color" })).toBeTruthy();
    expect(screen.getByLabelText("Inner spacing")).toBeTruthy();
    expect(screen.getByLabelText("Outer spacing")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.getByLabelText("Corner radius")).toBeTruthy();
    expect(screen.getByLabelText("Gap")).toBeTruthy();
  });

  it("toggles Bold: on from a weight of 600 up, a click writes 400, off writes 700", () => {
    const bold = editing();
    view(bold);
    const toggle = screen.getByRole("button", { name: "Bold" });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(bold.setStyle).toHaveBeenCalledWith("font-weight", "400");
  });

  it("writes 700 for a regular weight", () => {
    const regular = editing({ styleValue: (name) => (name === "font-weight" ? "400" : "") });
    view(regular);
    fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(regular.setStyle).toHaveBeenCalledWith("font-weight", "700");
  });
});

describe("colors from the page", () => {
  it("sets a token swatch as var(--token) on the chosen property", () => {
    const edit = editing();
    view(edit);
    fireEvent.click(screen.getByRole("radio", { name: "accent" }));
    expect(edit.setStyle).toHaveBeenCalledWith("color", "var(--accent)");
    fireEvent.click(screen.getByRole("radio", { name: "Background" }));
    fireEvent.click(screen.getByRole("radio", { name: "ink" }));
    expect(edit.setStyle).toHaveBeenLastCalledWith("background-color", "var(--ink)");
    expect(screen.queryByRole("radio", { name: "radius" })).toBeNull();
  });

  it("takes any other colour from Custom…", () => {
    const edit = editing();
    view(edit);
    fireEvent.change(screen.getByLabelText("Custom…"), { target: { value: "#00ff00" } });
    expect(edit.setStyle).toHaveBeenCalledWith("color", "#00ff00");
  });

  it("folds swatches past two rows behind +N and opens them with it", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(): void {}
        disconnect(): void {}
      }
    );
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(264);
    try {
      const tokens = Array.from({ length: 20 }, (_, i) => ({
        name: `--c${i}`,
        value: "#112233",
        kind: "color" as const
      }));
      view(editing({ tokens }));
      const group = screen.getByRole("radiogroup", { name: "Color · from this page" });
      expect(within(group).getAllByRole("radio")).toHaveLength(15);
      fireEvent.click(screen.getByRole("button", { name: "Show all 20 colors" }));
      expect(within(group).getAllByRole("radio")).toHaveLength(20);
      fireEvent.click(screen.getByRole("button", { name: "Show fewer colors" }));
      expect(within(group).getAllByRole("radio")).toHaveLength(15);
    } finally {
      width.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("offers Everywhere only for a token colour, and then changes the token itself", () => {
    const plain = editing();
    const { unmount } = render(<DesignEditView mode="light" edit={plain} />);
    expect((screen.getByRole("radio", { name: "Everywhere" }) as HTMLButtonElement).disabled).toBe(
      true
    );
    unmount();
    const tokened = editing({
      styleValue: (name) => (name === "color" ? "var(--accent)" : "")
    });
    view(tokened);
    const everywhere = screen.getByRole("radio", { name: "Everywhere" }) as HTMLButtonElement;
    expect(everywhere.disabled).toBe(false);
    fireEvent.click(everywhere);
    expect(
      screen.getByText("Everywhere changes the “accent” color on the whole page.")
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Custom…"), { target: { value: "#0055ff" } });
    expect(tokened.setToken).toHaveBeenCalledWith("--accent", "#0055ff");
    expect(tokened.setStyle).not.toHaveBeenCalled();
  });
});

describe("the two tiers", () => {
  it("keeps More options open for the next element and the next start", () => {
    localStorage.clear();
    const first = render(<DesignEditView mode="light" edit={editing()} />);
    expect(screen.queryByLabelText("Gap")).toBeNull();
    expect(screen.getByLabelText("Corner radius")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /More options/ }));
    expect(screen.getByLabelText("Gap")).toBeTruthy();
    first.unmount();
    view(editing());
    expect(screen.getByLabelText("Gap")).toBeTruthy();
    localStorage.clear();
  });

  it("turns the fields off for an element only Mokun can change and offers the sentence", () => {
    render(<DesignEditView mode="light" edit={editing()} ask={vi.fn(async () => null)} />);
    expect(screen.getByText(/only Mokun can change it/)).toBeTruthy();
    expect(
      (screen.getByLabelText("Corner radius").closest("fieldset") as HTMLFieldSetElement).disabled
    ).toBe(true);
  });
});

describe("the scope of a change", () => {
  const alike = {
    count: 4,
    kept: 0,
    all: false,
    refusal: null,
    outlined: [],
    setAll: vi.fn(),
    setPeeking: vi.fn()
  };

  it("offers this one or all of its kind, and says how many are left as they are", () => {
    view(editing({ alike }));
    expect(screen.getByRole("radio", { name: "Only this one" }).getAttribute("aria-checked")).toBe(
      "true"
    );
    fireEvent.click(screen.getByRole("radio", { name: "All 4" }));
    expect(alike.setAll).toHaveBeenCalledWith(true);
    expect(screen.queryByText(/set differently/)).toBeNull();
  });

  it("asks for the outlines while the choice is pointed at, before anything is chosen", () => {
    view(editing({ alike }));
    const scope = screen.getByRole("radiogroup", { name: "Apply changes to" });
    fireEvent.pointerEnter(scope.parentElement!);
    expect(alike.setPeeking).toHaveBeenLastCalledWith(true);
    fireEvent.pointerLeave(scope.parentElement!);
    expect(alike.setPeeking).toHaveBeenLastCalledWith(false);
  });

  it("names the kept ones while all are chosen", () => {
    view(editing({ alike: { ...alike, all: true, kept: 2 } }));
    expect(screen.getByText("2 set differently, left as is")).toBeTruthy();
  });

  it("is absent when there is no other of its kind", () => {
    view(editing());
    expect(screen.queryByRole("radiogroup", { name: "Apply changes to" })).toBeNull();
  });
});
