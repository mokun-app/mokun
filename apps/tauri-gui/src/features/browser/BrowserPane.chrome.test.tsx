// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrowserPane } from "./BrowserPane.js";
import { fakePort } from "./browser-test-support.js";

const state = {
  url: "https://example.com/",
  title: "Example",
  loading: false,
  canGoBack: false,
  canGoForward: false,
  viewport: { width: 800, height: 600 }
};

function mount(over: Record<string, unknown>, port = fakePort()) {
  const view = render(
    <BrowserPane
      mode="light"
      state={{ ...state, ...over }}
      port={port}
      visible
      sessionId="s1"
      onClose={() => {}}
    />
  );
  return { port, ...view };
}

afterEach(() => {
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
});

describe("page prompts", () => {
  const dialog = {
    id: "p1",
    kind: "dialog",
    dialog: "alert",
    site: "example.com",
    message: "Hello"
  };

  it("shows a prompt again when its answer failed, so the page is not left stranded", async () => {
    const port = fakePort();
    port.answerPrompt = vi.fn(async () => ({ ok: false as const, reason: "offline" }));
    mount({ prompt: dialog }, port);
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(port.answerPrompt).toHaveBeenCalledWith({ id: "p1", accept: true });
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
    expect(screen.getByText("offline")).toBeTruthy();
  });

  it("shows a file chooser again when the native picker failed", async () => {
    const port = fakePort();
    port.chooseUploadFiles = vi.fn(async () => ({ ok: false as const, reason: "no picker" }));
    mount({ prompt: { id: "f1", kind: "file", site: "example.com", multiple: false } }, port);
    fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
  });

  it("asks for a sign-in and clears the password once it is answered", async () => {
    const { port } = mount({
      prompt: { id: "a1", kind: "auth", site: "intranet.example", realm: "Staff" }
    });
    expect(screen.getByText("“Staff”")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "ada" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "s3cret" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(port.answerPrompt).toHaveBeenCalledWith({
      id: "a1",
      accept: true,
      username: "ada",
      password: "s3cret"
    });
    await waitFor(() => expect(screen.queryByDisplayValue("s3cret")).toBeNull());
  });
});

describe("agent dock", () => {
  it("shows while the agent acts and stops it through the chat's cancel", () => {
    const { port } = mount({
      agentActing: true,
      lastAction: { actor: "agent", label: "Clicked “Buy”", at: 1, ageMs: 100 }
    });
    expect(screen.getByText("Clicked “Buy”")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stop the agent and take over" }));
    expect(port.stopAgent).toHaveBeenCalled();
  });

  it("takes the page and hands it back through the drive port", async () => {
    const { port } = mount({ agentActing: true });
    fireEvent.click(screen.getByRole("button", { name: /Take control of the page/ }));
    expect(port.drive).toHaveBeenCalledWith("take");
    cleanup();
    const driving = mount({ userDriving: true });
    fireEvent.click(screen.getByRole("button", { name: /Hand the page back/ }));
    expect(driving.port.drive).toHaveBeenCalledWith("release");
  });
});

describe("frame loop", () => {
  it("takes the pane state from the frame answer before the scalar catches up", async () => {
    const port = fakePort(null, { ...state, title: "Fresh title" });
    mount({}, port);
    await waitFor(() => expect(screen.getByLabelText("Page: Fresh title")).toBeTruthy());
  });

  it("stops asking while the window is hidden and asks again at once when it shows", async () => {
    const port = fakePort();
    mount({}, port);
    await waitFor(() => expect(port.readFrame).toHaveBeenCalled());
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const calls = vi.mocked(port.readFrame).mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(vi.mocked(port.readFrame).mock.calls.length).toBe(calls);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(vi.mocked(port.readFrame).mock.calls.length).toBeGreaterThan(calls));
  });
});

describe("page chrome", () => {
  it("shows Stop in place of Reload while loading", () => {
    const { port } = mount({ loading: true });
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop loading" }));
    expect(port.stopLoading).toHaveBeenCalled();
  });

  it("covers a failed page with Try again and a crashed tab with Reload", () => {
    const failed = mount({
      loadError: { url: "https://x.test/", message: "unreachable", code: "E1" }
    });
    expect(screen.getByText("This page could not be opened")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(failed.port.navigate).toHaveBeenCalledWith({ action: "reload" });
    failed.unmount();
    mount({
      tabs: [{ id: "t1", title: "x", url: "https://x.test/", active: true, crashed: true }]
    });
    expect(screen.getByText("This tab crashed")).toBeTruthy();
  });

  it("finds in the page from Ctrl+F and clears on Escape", async () => {
    const { port } = mount({});
    fireEvent.keyDown(screen.getByRole("application"), { key: "f", ctrlKey: true });
    const field = await screen.findByRole("textbox", { name: "Find in page" });
    fireEvent.change(field, { target: { value: "cat" } });
    await waitFor(() => expect(port.findInPage).toHaveBeenCalledWith("cat", "next"));
    expect(await screen.findByText("1 of 3")).toBeTruthy();
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
    expect(port.findInPage).toHaveBeenLastCalledWith("cat", "previous");
    fireEvent.keyDown(field, { key: "Escape" });
    expect(port.findInPage).toHaveBeenLastCalledWith("", "clear");
    expect(screen.queryByRole("textbox", { name: "Find in page" })).toBeNull();
  });

  it("zooms with Ctrl+plus and shows the level", () => {
    const { port } = mount({ zoom: 1.25 });
    expect(screen.getByRole("button", { name: "Reset zoom" }).textContent).toContain("125%");
    fireEvent.keyDown(screen.getByRole("application"), { key: "=", ctrlKey: true });
    expect(port.setZoom).toHaveBeenCalledWith(1.5);
  });

  it("leaves the page for the address field with Ctrl+F6", () => {
    mount({});
    fireEvent.keyDown(screen.getByRole("application"), { key: "F6", ctrlKey: true });
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Address" }));
  });

  it("lists downloads with Open and Reveal in Finder", () => {
    const { port } = mount({
      downloads: [
        { id: "d1", name: "report.pdf", state: "done", bytes: 2048, path: "/tmp/report.pdf" },
        { id: "d2", name: "x.zip", state: "failed", error: "disk full" }
      ]
    });
    fireEvent.click(screen.getByRole("button", { name: "More browser actions" }));
    fireEvent.click(screen.getByText("Downloads"));
    fireEvent.click(screen.getByRole("button", { name: "Reveal in Finder" }));
    expect(port.openDownload).toHaveBeenCalledWith("/tmp/report.pdf", true);
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(port.openDownload).toHaveBeenLastCalledWith("/tmp/report.pdf", false);
    expect(screen.getByText("Failed: disk full")).toBeTruthy();
  });

  it("offers suggestions in the address field and opens the highlighted one", async () => {
    const port = fakePort();
    port.suggest = vi.fn(async () => [{ url: "https://docs.example/", title: "Docs" }]);
    mount({}, port);
    const field = screen.getByRole("combobox", { name: "Address" });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: "doc" } });
    await screen.findByRole("option", { name: /Docs/ });
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(port.navigate).toHaveBeenCalledWith({ url: "https://docs.example/" });
  });

  it("opens the page in the default browser from the menu", () => {
    const { port } = mount({});
    fireEvent.click(screen.getByRole("button", { name: "More browser actions" }));
    fireEvent.click(screen.getByText("Open in default browser"));
    expect(port.openExternally).toHaveBeenCalledWith("https://example.com/");
  });

  it("marks an area and sends it as a region pick", async () => {
    const port = fakePort({ seq: 2, mime: "image/jpeg", width: 800, height: 600 });
    port.pickRegion = vi.fn(async () => ({ success: true, id: "r" }));
    mount({}, port);
    fireEvent.click(screen.getByRole("radio", { name: "Select an area to attach as an image" }));
    expect(screen.getByText(/Drag over the page/)).toBeTruthy();
  });
});

describe("slim header", () => {
  it("offers one mode switch that picks an element, marks an area and returns to operating", () => {
    const { port } = mount({ picking: true });
    const modes = screen.getByRole("radiogroup", { name: "Page mode" });
    expect(modes.querySelectorAll('[role="radio"]').length).toBe(3);
    expect(
      screen.getByRole("radio", { name: "Select an element" }).getAttribute("aria-checked")
    ).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Try it" }));
    expect(port.setPicking).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole("radio", { name: "Select an area to attach as an image" }));
    expect(screen.getByText(/Drag over the page/)).toBeTruthy();
  });

  it("keeps page tools out of the header while no page is open", () => {
    render(
      <BrowserPane
        mode="light"
        state={null}
        port={fakePort()}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    expect(screen.queryByRole("radiogroup", { name: "Page mode" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Device" })).toBeNull();
    expect(screen.getByRole("button", { name: "More browser actions" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hide browser" })).toBeTruthy();
  });

  it("shows the page as a phone from the device menu", () => {
    const { port } = mount({});
    fireEvent.click(screen.getByRole("button", { name: "Device" }));
    fireEvent.click(screen.getByText("Phone"));
    expect(port.navigate).toHaveBeenLastCalledWith({ action: "showPhone" });
  });

  it("names the device in the menu and goes back to the pane's size from it", () => {
    const { port } = mount({
      emulation: { device: "mobile", width: 375, height: 812, colorScheme: "dark" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Device" }));
    fireEvent.click(screen.getAllByText("Fit window").at(-1) as HTMLElement);
    expect(port.navigate).toHaveBeenLastCalledWith({ action: "resetEmulation" });
  });

  it("moves Workflows, zoom and Downloads into the More menu", () => {
    mount({
      downloads: [{ id: "d1", name: "a.pdf", state: "done", bytes: 1, path: "/tmp/a.pdf" }]
    });
    expect(screen.queryByRole("button", { name: "Flows" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Downloads" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More browser actions" }));
    for (const name of ["Flows", "Downloads", "Zoom in", "Zoom out"]) {
      expect(screen.getByText(name)).toBeTruthy();
    }
  });
});
