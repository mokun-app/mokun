// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { InlineWidgetCard } from "./InlineWidget.js";
import type { InlineWidgetView } from "../../domain/presentation.js";

describe("InlineWidgetCard", () => {
  it("renders a table with header and numeric cells", () => {
    const widget: InlineWidgetView = {
      kind: "table",
      title: "Results",
      subtitle: "3 rows",
      columns: [
        { key: "name", label: "Name" },
        { key: "n", label: "N", numeric: true }
      ],
      rows: [{ name: "A", n: 1 }]
    };
    render(<InlineWidgetCard mode="light" widget={widget} />);
    expect(screen.getByText("Results")).toBeDefined();
    expect(screen.getByText("Name")).toBeDefined();
    expect(screen.getByText("A")).toBeDefined();
    expect(screen.getByText("1")).toBeDefined();
  });

  it("renders cards and metric strips", () => {
    render(
      <InlineWidgetCard
        mode="dark"
        widget={{ kind: "cards", title: "Cards", items: [{ title: "Card", subtitle: "sub" }] }}
      />
    );
    expect(screen.getByText("Card")).toBeDefined();
    expect(screen.getByText("sub")).toBeDefined();
    render(
      <InlineWidgetCard
        mode="dark"
        widget={{
          kind: "metric-strip",
          title: "Metrics",
          metrics: [{ label: "Latency", value: "12ms", tone: "success" }]
        }}
      />
    );
    expect(screen.getByText("Latency")).toBeDefined();
    expect(screen.getByText("12ms")).toBeDefined();
  });

  it("does not render an image for an unsafe URL", () => {
    render(
      <InlineWidgetCard
        mode="light"
        widget={{
          kind: "image-gallery",
          title: "Gallery",
          items: [{ title: "pic", imageUrl: "javascript:alert(1)" }]
        }}
      />
    );
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("pic")).toBeDefined();
  });
});

describe("InlineWidgetCard answers", () => {
  afterEach(cleanup);

  const options: InlineWidgetView = {
    kind: "cards",
    title: "Optionen",
    items: [{ title: "A", reply: "Nimm A" }, { title: "B" }],
    replies: ["Zeig mehr", "Als Tabelle"]
  };

  it("sends a follow-up reply by index and goes inert while the runtime takes it", async () => {
    const onReply = vi.fn(async () => null);
    render(<InlineWidgetCard mode="light" widget={options} onReply={onReply} />);
    fireEvent.click(screen.getByRole("button", { name: "Als Tabelle" }));
    expect(onReply).toHaveBeenCalledWith({ reply: 1 });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Zeig mehr" }).hasAttribute("disabled")).toBe(true)
    );
    fireEvent.click(screen.getByRole("button", { name: "Zeig mehr" }));
    expect(onReply).toHaveBeenCalledOnce();
  });

  it("makes only items with a reply clickable, with the reply as tooltip", () => {
    const onReply = vi.fn(async () => null);
    render(<InlineWidgetCard mode="dark" widget={options} onReply={onReply} />);
    const item = screen.getByTitle("Nimm A");
    fireEvent.click(item);
    expect(onReply).toHaveBeenCalledWith({ item: 0 });
    expect(screen.queryByTitle("B")).toBeNull();
  });

  it("draws a stored answer and keeps every target inert", () => {
    const onReply = vi.fn(async () => null);
    render(
      <InlineWidgetCard
        mode="light"
        widget={{ ...options, chosen: { item: 0 } }}
        onReply={onReply}
      />
    );
    expect(screen.getByTitle("Nimm A").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Zeig mehr" }));
    expect(onReply).not.toHaveBeenCalled();
  });

  it("shows the runtime's refusal and opens the widget again", async () => {
    const onReply = vi.fn(async () => "this widget was already answered");
    render(<InlineWidgetCard mode="light" widget={options} onReply={onReply} />);
    fireEvent.click(screen.getByRole("button", { name: "Zeig mehr" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "this widget was already answered"
    );
    expect(screen.getByRole("button", { name: "Zeig mehr" }).hasAttribute("disabled")).toBe(false);
  });

  it("is read-only without a reply port", () => {
    render(<InlineWidgetCard mode="light" widget={options} />);
    expect(screen.getByRole("button", { name: "Zeig mehr" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByTitle("Nimm A")).toBeNull();
  });

  it("draws the chart at the card's width in the text color", () => {
    render(
      <InlineWidgetCard
        mode="dark"
        widget={{
          kind: "chart",
          title: "Umsatz",
          chartSvg:
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 405"><text fill="currentColor">Jan</text></svg>'
        }}
      />
    );
    const chart = screen.getByRole("img", { name: "Umsatz" });
    expect(chart.querySelector("svg")?.getAttribute("width")).toBe("100%");
    expect(chart.textContent).toBe("Jan");
  });
});
