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
    comment: { add: vi.fn(async () => true), error: null },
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
  it("only notes a comment: Return or the Note button, nothing is sent", async () => {
    const props = renderBody();
    const field = screen.getByLabelText("Comment text");
    fireEvent.change(field, { target: { value: "Shorter" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(props.comment.add).toHaveBeenCalledWith("Shorter"));
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: /Send to Mokun|Just note it/ })).toBeNull();
  });

  it("fills the field from a quick request and notes it with the Note button", async () => {
    const props = renderBody();
    fireEvent.click(screen.getByRole("button", { name: "Shorter" }));
    expect((screen.getByLabelText("Comment text") as HTMLTextAreaElement).value).toBe(
      "Make it shorter"
    );
    fireEvent.click(screen.getByRole("button", { name: "Note" }));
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
