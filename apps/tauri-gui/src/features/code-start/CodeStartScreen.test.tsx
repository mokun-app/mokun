// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CodeStartScreen, type CodeStartScreenProps } from "./CodeStartScreen.js";
import type { WelcomeRecentSpace } from "../welcome/WelcomeRecentSpaceRow.js";

const folder = (id: string, name: string): WelcomeRecentSpace => ({
  id,
  name,
  path: `/work/${name}`,
  lastOpened: Date.now() - 60_000
});
const ALPHA = folder("a", "alpha");
const BETA = folder("b", "beta");

function renderStart(props: Partial<CodeStartScreenProps> = {}): CodeStartScreenProps {
  const full: CodeStartScreenProps = {
    mode: "light",
    platform: "macos",
    folders: [ALPHA, BETA],
    initialFolder: ALPHA,
    onPickFolder: async () => null,
    onStart: async () => {},
    onSelectSurface: () => {},
    ...props
  };
  render(<CodeStartScreen {...full} />);
  return full;
}

const field = (): HTMLElement => screen.getByRole("textbox");

describe("CodeStartScreen", () => {
  it("shows the chosen folder once, with the recents only in the chip's menu", () => {
    renderStart();
    expect(screen.getByRole("button", { name: /Folder: alpha/ }).getAttribute("title")).toBe(
      "/work/alpha"
    );
    expect(screen.queryByRole("button", { name: /^Open / })).toBeNull();
    expect(screen.queryByText("Recent folders")).toBeNull();
    expect(field().getAttribute("placeholder")).toBe("Start a chat in alpha");
  });

  it("moves a recent picked in the chip's menu into the chip", () => {
    renderStart();
    fireEvent.click(screen.getByRole("button", { name: /Folder: alpha/ }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "beta" }));
    expect(screen.getByRole("button", { name: /Folder: beta/ })).toBeDefined();
    expect(field().getAttribute("placeholder")).toBe("Start a chat in beta");
  });

  it("cannot send without a folder, and says why", async () => {
    const onStart = vi.fn(async () => {});
    renderStart({ initialFolder: null, folders: [], onStart });
    // The reason is on screen before anything is sent, beside the chip.
    expect(screen.getByText(/works in a project folder/)).toBeDefined();
    expect(field().getAttribute("placeholder")).toBe("Describe what to build, fix or explain");
    fireEvent.change(field(), { target: { value: "build a thing" } });
    const send = screen.getByRole("button", { name: "Send" });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(send);
    await Promise.resolve();
    expect(screen.getAllByText(/works in a project folder/).length).toBe(1);
    expect(onStart).not.toHaveBeenCalled();
    expect((field() as HTMLTextAreaElement).value).toBe("build a thing");
    expect(screen.getByRole("button", { name: "Choose folder…" })).toBeDefined();
  });

  it("opens the chosen folder with the typed text", async () => {
    const onStart = vi.fn(async () => {});
    renderStart({ onStart });
    fireEvent.change(field(), { target: { value: "  fix the build " } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(onStart).toHaveBeenCalledWith(
        ALPHA,
        expect.objectContaining({ text: "fix the build", staged: [] })
      )
    );
    await waitFor(() => expect((field() as HTMLTextAreaElement).value).toBe(""));
  });

  it("keeps the text and shows the error when opening fails", async () => {
    renderStart({
      onStart: async () => {
        throw new Error("The folder is gone");
      }
    });
    fireEvent.change(field(), { target: { value: "fix the build" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText(/The folder is gone/);
    expect((field() as HTMLTextAreaElement).value).toBe("fix the build");
  });

  it("asks for the native dialog only from the chip's own entry", async () => {
    const onPickFolder = vi.fn(async () => folder("c", "gamma"));
    renderStart({ initialFolder: null, folders: [], onPickFolder });
    expect(onPickFolder).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Choose folder…" }));
    await screen.findByText("gamma");
    expect(onPickFolder).toHaveBeenCalledTimes(1);
  });

  it("leaves for another tab through the mode switch", () => {
    const onSelectSurface = vi.fn();
    renderStart({ onSelectSurface });
    fireEvent.click(screen.getByRole("radio", { name: /Chat/ }));
    expect(onSelectSurface).toHaveBeenCalledWith("chat");
  });
});
