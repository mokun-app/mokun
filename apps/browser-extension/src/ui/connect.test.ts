// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { contract } from "../test/contract";
import { tab } from "../test/chromeStub";
import { closePage, createPageWorld, openPage } from "../test/renderPage";
import { computeTokenProof, getOrCreateAuthToken, isPaired } from "./pairing";

const { params } = contract.connectPage;
const { relayUrl } = contract.tokenProofVector;

function search(extra: Record<string, string> = {}): string {
  return `?${new URLSearchParams({
    [params.relayUrl!]: relayUrl,
    [params.client!]: JSON.stringify({ name: "Research tool" }),
    [params.protocolVersion!]: String(contract.protocolVersion),
    ...extra
  })}`;
}

const CANDIDATES = {
  groups: [{ id: 3, title: "Reading", color: "blue", tabs: [tab(1), tab(2)] }],
  tabs: [tab(5), tab(6)]
};

type Message = { type: string; selection?: object; options?: { pairToken?: string } };

async function open(
  options: { candidates?: object; connect?: object; query?: string } = {}
): Promise<ReturnType<typeof createPageWorld>> {
  const world = createPageWorld(({ type }) => {
    if (type === "getCandidates") return options.candidates ?? CANDIDATES;
    if (type === "connect") return options.connect ?? { success: true };
    return { success: true };
  });
  await openPage(() => import("./connect"), options.query ?? search());
  return world;
}

const sent = (world: Awaited<ReturnType<typeof open>>, type: string): Message[] =>
  world.sendMessage.mock.calls.map(([m]) => m as Message).filter((m) => m.type === type);

const allow = () => fireEvent.click(screen.getByRole("button", { name: "allow" }));
const box = (label: string) =>
  screen.getByText(label).closest("label")!.querySelector("input") as HTMLInputElement;

afterEach(closePage);

describe("connect page: pairing", () => {
  it("asks on a first connection and pairs when the box is ticked and Mokun accepts", async () => {
    const world = await open();
    await screen.findByRole("button", { name: "allow" });
    fireEvent.click(box("pairLabel"));
    allow();
    await screen.findByText("connected");
    expect(sent(world, "connect")[0]!.options!.pairToken).toBe(getOrCreateAuthToken());
    expect(isPaired()).toBe(true);
  });

  it("stays unpaired when the connection is refused", async () => {
    await open({ connect: { success: false, error: "Refused" } });
    await screen.findByRole("button", { name: "allow" });
    fireEvent.click(box("pairLabel"));
    allow();
    await screen.findByText("Refused");
    expect(isPaired()).toBe(false);
  });

  it("connects without asking on a valid proof and keeps it out of the address", async () => {
    const proof = await computeTokenProof(getOrCreateAuthToken(), relayUrl);
    const world = await open({ query: search({ [params.tokenProof!]: proof }) });
    await screen.findByText("connected");
    expect(sent(world, "connect")[0]).toMatchObject({ selection: {} });
    expect(sent(world, "connect")[0]!.options).not.toHaveProperty("pairToken");
    expect(window.location.search).not.toContain(params.tokenProof);
  });

  it("asks again when the proof no longer matches the token", async () => {
    const proof = await computeTokenProof("invented-revoked-token", relayUrl);
    const world = await open({ query: search({ [params.tokenProof!]: proof }) });
    await screen.findByRole("button", { name: "allow" });
    expect(sent(world, "connect")).toEqual([]);
  });
});

describe("connect page: errors", () => {
  it.each(Object.entries(contract.userErrorMessages))("shows the text of %s", async (key, id) => {
    await open({ connect: { success: false, error: "Log text", errorKey: key } });
    await screen.findByRole("button", { name: "allow" });
    allow();
    await screen.findByText(id);
    expect(screen.queryByText("Log text")).toBeNull();
  });

  it("names the client when a failure says nothing", async () => {
    const world = await open({ connect: { success: false } });
    await screen.findByRole("button", { name: "allow" });
    allow();
    await screen.findByText("connectFailed");
    expect(world.stub.i18n.getMessage).toHaveBeenCalledWith("connectFailed", ["Research tool"]);
  });

  it.each([
    ["errorRelayMissing", ""],
    ["errorProtocolTooNew", search({ [params.protocolVersion!]: "99" })],
    ["errorProtocolTooOld", search({ [params.protocolVersion!]: "1" })]
  ])("refuses a request with %s and asks the worker nothing", async (message, query) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const world = await open({ query });
    await screen.findByText(message);
    expect(world.sendMessage).not.toHaveBeenCalled();
  });
});

describe("connect page: tab picker", () => {
  it("picks tabs or one group, never both, and sends the pick", async () => {
    const world = await open();
    await screen.findByText("selectedNothing");
    fireEvent.click(box("Page 5"));
    screen.getByText("selectedTabOne");
    fireEvent.click(box("Page 6"));
    screen.getByText("selectedTabsOther");
    fireEvent.click(box("Page 5"));
    screen.getByText("selectedTabOne");
    fireEvent.click(box("Reading"));
    screen.getByText("selectedGroup");
    expect(box("Page 6").checked).toBe(false);
    allow();
    await waitFor(() =>
      expect(sent(world, "connect")[0]).toMatchObject({ selection: { groupId: 3 } })
    );
  });

  it("shows no list when there is nothing to pick, and still allows", async () => {
    const world = await open({ candidates: { groups: [], tabs: [] } });
    await screen.findByRole("button", { name: "allow" });
    expect(screen.queryByText("groupsTitle")).toBeNull();
    expect(screen.queryByText("tabsTitle")).toBeNull();
    allow();
    await waitFor(() => expect(sent(world, "connect")[0]).toMatchObject({ selection: {} }));
  });
});
