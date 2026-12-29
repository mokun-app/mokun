// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DesignSelectBody } from "./DesignSelectBody.js";

const target = {
  anchor: {
    selector: "h1",
    label: "Heading · “Ride Vienna”",
    rect: { x: 0, y: 0, width: 10, height: 10 },
    viewport: { width: 100, height: 100 }
  },
  text: "Ride Vienna",
  style: {}
};

function renderBody() {
  const props = {
    comment: { add: vi.fn(async () => true), askFiled: vi.fn(async () => true), error: null },
    askInChat: vi.fn(async (): Promise<string | null> => null),
    onClose: vi.fn()
  };
  render(
    <DesignSelectBody
      mode="light"
      selection={{ id: 1, target, element: {}, elements: [{}] }}
      {...props}
    />
  );
  return props;
}

describe("DesignSelectBody", () => {
  it("sends the comment as a request on Return", async () => {
    const props = renderBody();
    const field = screen.getByLabelText("Comment text");
    fireEvent.change(field, { target: { value: "Shorter" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(props.comment.add).toHaveBeenCalledWith("Shorter"));
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
    expect(props.comment.askFiled).toHaveBeenCalled();
  });

  it("only files a saved note, says nothing changed and still offers to ask", async () => {
    const props = renderBody();
    fireEvent.change(screen.getByLabelText("Comment text"), { target: { value: "Shorter" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as note" }));
    await waitFor(() => expect(screen.getByText(/Nothing on the page has changed/)).toBeTruthy());
    expect(props.comment.askFiled).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Ask Mokun to change" }));
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
  });

  it("fills the field from a quick request and saves it as a note", async () => {
    const props = renderBody();
    fireEvent.click(screen.getByRole("button", { name: "Shorter" }));
    expect((screen.getByLabelText("Comment text") as HTMLTextAreaElement).value).toBe(
      "Make it shorter"
    );
    fireEvent.click(screen.getByRole("button", { name: "Save as note" }));
    await waitFor(() => expect(props.comment.add).toHaveBeenCalledWith("Make it shorter"));
  });

  it("mentions the element in the chat from the header", async () => {
    const props = renderBody();
    fireEvent.click(screen.getByRole("button", { name: "Add to message" }));
    await waitFor(() => expect(props.askInChat).toHaveBeenCalled());
  });

  it("shows why the element could not become a reference", async () => {
    const props = renderBody();
    props.askInChat.mockResolvedValueOnce("The composer is busy");
    fireEvent.click(screen.getByRole("button", { name: "Add to message" }));
    expect(await screen.findByText("The composer is busy")).toBeTruthy();
  });

  it("is the comment form alone, without tabs or edit controls", () => {
    renderBody();
    expect(screen.queryByRole("radio", { name: "Change" })).toBeNull();
    expect(screen.getByLabelText("Comment text")).toBeTruthy();
  });
});
