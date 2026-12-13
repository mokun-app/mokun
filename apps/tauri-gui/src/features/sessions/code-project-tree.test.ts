import { describe, expect, it } from "vitest";
import type { SessionActivityView } from "../../application/session-activity.js";
import type { SessionSummary } from "../../application/session-store.js";
import {
  NO_WORKSPACE_RUNTIMES,
  buildCodeProjectTree,
  codeArchivedCount,
  codeChatActivity,
  codeFolderAsleep,
  codeProjectAttention,
  codeSleepVerdict,
  readWorkspaceRuntimes,
  type CodeFolder
} from "./code-project-tree.js";

const ORBIT: CodeFolder = {
  root: "/home/ada/orbit",
  name: "orbit",
  recentId: "r1",
  lastOpened: 300
};
const LEDGER: CodeFolder = {
  root: "/home/ada/ledger",
  name: "ledger",
  recentId: "r2",
  lastOpened: 200
};
const ATLAS: CodeFolder = {
  root: "/home/ada/atlas",
  name: "atlas",
  recentId: "r3",
  lastOpened: 100
};

function chat(id: string, root: string, updatedAt: number, extra: Partial<SessionSummary> = {}) {
  return { id, title: id, updatedAt, workspaceRoot: root, ...extra } satisfies SessionSummary;
}

function row(status: SessionActivityView["status"], extra: Partial<SessionActivityView> = {}) {
  return {
    status,
    generating: status === "running",
    phase: status === "running" ? "streaming" : "idle",
    pendingPermission: status === "waiting_permission",
    pendingUserInput: status === "waiting_input",
    error: null,
    ...extra
  };
}

describe("buildCodeProjectTree", () => {
  it("lists every folder with its chats: the one in front from its own catalog", () => {
    const own = [chat("own-1", "/home/ada/orbit", 10), chat("draft", "", 11)];
    const all = [
      chat("stale-own", "/home/ada/orbit", 5),
      chat("l1", "/home/ada/ledger/", 50),
      chat("l2", "/home/ada/ledger", 40, { archivedAt: 1 }),
      chat("elsewhere", "/home/ada/forgotten", 60)
    ];
    const tree = buildCodeProjectTree([ORBIT, LEDGER, ATLAS], ORBIT, own, all);
    const byName = Object.fromEntries(tree.map((node) => [node.folder.name, node]));
    expect(byName.orbit?.sessions.map((session) => session.id)).toEqual(["own-1", "draft"]);
    expect(byName.ledger?.sessions.map((session) => session.id)).toEqual(["l1"]);
    expect(byName.atlas?.sessions).toEqual([]);
    expect(tree).toHaveLength(3);
  });

  it("lists the folder in front from the shared listing until its runtime serves it", () => {
    const all = [chat("o-old", "/home/ada/orbit", 5), chat("l1", "/home/ada/ledger", 50)];
    const stale = [chat("from-the-previous-runtime", "/home/ada/ledger", 70)];
    const switching = buildCodeProjectTree([ORBIT, LEDGER], ORBIT, null, all);
    const orbit = switching.find((node) => node.folder.name === "orbit");
    expect(orbit?.sessions.map((session) => session.id)).toEqual(["o-old"]);
    const served = buildCodeProjectTree([ORBIT, LEDGER], ORBIT, stale, all);
    expect(served.find((node) => node.folder.name === "orbit")?.sessions[0]?.id).toBe(
      "from-the-previous-runtime"
    );
  });

  it("adds the folder in front when it is not a recent, keeping a recent's lease", () => {
    const handed: CodeFolder = { root: "/srv/fixture", name: "fixture" };
    expect(buildCodeProjectTree([], handed, [], []).map((node) => node.folder)).toEqual([handed]);
    const tree = buildCodeProjectTree([ORBIT], { root: "/home/ada/orbit/", name: "Orbit" }, [], []);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.folder.recentId).toBe("r1");
    expect(tree[0]?.folder.name).toBe("Orbit");
  });

  it("orders unplaced folders by when they were opened, never by chat activity", () => {
    const tree = buildCodeProjectTree(
      [ATLAS, LEDGER, ORBIT],
      null,
      [],
      [chat("a1", "/home/ada/atlas", 900)]
    );
    expect(tree.map((node) => node.folder.name)).toEqual(["orbit", "ledger", "atlas"]);
  });

  it("leads with the pinned folders, then the user's order, unplaced ones first", () => {
    const key = (root: string): string => root;
    const ranking = {
      pinned: new Set([key(ATLAS.root)]),
      order: [key(ORBIT.root), key(LEDGER.root)]
    };
    const tree = buildCodeProjectTree([ORBIT, LEDGER, ATLAS], null, [], [], ranking);
    expect(tree.map((node) => node.folder.name)).toEqual(["atlas", "orbit", "ledger"]);
    expect(tree[0]?.project.pinned).toBe(true);
    const swapped = buildCodeProjectTree([ORBIT, LEDGER, ATLAS], null, [], [], {
      pinned: new Set(),
      order: [key(LEDGER.root), key(ORBIT.root)]
    });
    // Atlas has no place yet: it comes before the placed ones.
    expect(swapped.map((node) => node.folder.name)).toEqual(["atlas", "ledger", "orbit"]);
  });

  it("lists no created-but-unsent chat and counts the archived ones of the listed folders", () => {
    const own = [
      chat("sent", "/home/ada/orbit", 10),
      chat("fresh", "/home/ada/orbit", 11, { unsent: true })
    ];
    const all = [
      chat("l1", "/home/ada/ledger", 50),
      chat("l2", "/home/ada/ledger", 40, { archivedAt: 1 }),
      chat("gone", "/home/ada/forgotten", 60, { archivedAt: 1 })
    ];
    const tree = buildCodeProjectTree([ORBIT, LEDGER], ORBIT, own, all);
    expect(
      tree.find((node) => node.folder.name === "orbit")?.sessions.map((row) => row.id)
    ).toEqual(["sent"]);
    expect(codeArchivedCount([ORBIT, LEDGER], ORBIT, own, all)).toBe(1);
  });

  it("draws a folder with a folder glyph and the colour its name picks, the same every time", () => {
    const [first] = buildCodeProjectTree([ORBIT], null, [], []);
    const [again] = buildCodeProjectTree([{ ...ORBIT, root: "/elsewhere/orbit" }], null, [], []);
    expect(first?.project.icon).toBe("folder");
    expect(first?.project.color).toBe(again?.project.color);
  });
});

describe("readWorkspaceRuntimes", () => {
  it("reads the probe rows of the shell's other runtimes", () => {
    const runtimes = readWorkspaceRuntimes([
      {
        workspace: "/home/ada/ledger/",
        pooled: true,
        busy: true,
        sessionActivity: { l1: row("running") },
        unseenCompletions: ["l3"]
      },
      { workspace: "/home/ada/atlas", pooled: false, busy: false, sessionActivity: {} },
      { workspace: "", pooled: true },
      "garbage"
    ]);
    expect([...runtimes.pooled]).toEqual(["/home/ada/ledger"]);
    expect([...runtimes.busy]).toEqual(["/home/ada/ledger"]);
    expect(runtimes.activity.l1?.status).toBe("running");
    expect(runtimes.activity.l3?.done).toBe(true);
  });

  it("is empty for anything but a list", () => {
    expect(readWorkspaceRuntimes(null)).toBe(NO_WORKSPACE_RUNTIMES);
  });
});

describe("attention and sleep", () => {
  const tree = buildCodeProjectTree(
    [ORBIT, LEDGER, ATLAS],
    ORBIT,
    [chat("o1", "/home/ada/orbit", 1)],
    [chat("l1", "/home/ada/ledger", 2), chat("l2", "/home/ada/ledger", 3)]
  );
  const node = (name: string) => tree.find((entry) => entry.folder.name === name)!;
  const activeId = "/home/ada/orbit";

  it("shows a chat running in another folder on its row and its folder's chip", () => {
    const runtimes = readWorkspaceRuntimes([
      {
        workspace: "/home/ada/ledger",
        pooled: true,
        busy: true,
        sessionActivity: { l1: row("running"), l2: row("waiting_permission") }
      }
    ]);
    const live = { o1: row("idle") };
    expect(codeChatActivity(live, runtimes).l1?.status).toBe("running");
    expect(codeChatActivity(live, runtimes).o1?.status).toBe("idle");
    const chip = codeProjectAttention(node("ledger"), activeId, live, runtimes, null);
    expect(chip).toEqual({ needsYou: 1, running: 1, hasUnseenResult: false });
  });

  it("counts a busy runtime whose rows could not be read as one running", () => {
    const runtimes = readWorkspaceRuntimes([{ workspace: "/home/ada/ledger", pooled: true }]);
    expect(codeProjectAttention(node("ledger"), activeId, {}, runtimes, null).running).toBe(1);
  });

  it("reads the folder in front from its live activity only", () => {
    const live = { o1: row("running") };
    const runtimes = readWorkspaceRuntimes([
      { workspace: "/home/ada/orbit", pooled: true, busy: false, sessionActivity: {} }
    ]);
    expect(codeProjectAttention(node("orbit"), activeId, live, runtimes, null).running).toBe(1);
  });

  it("says a folder sleeps unless it is in front or parked, and never sleeps a working one", () => {
    const runtimes = readWorkspaceRuntimes([
      { workspace: "/home/ada/ledger", pooled: true, busy: true },
      { workspace: "/home/ada/atlas", pooled: false, busy: false }
    ]);
    expect(codeFolderAsleep(node("orbit"), activeId, runtimes)).toBe(false);
    expect(codeFolderAsleep(node("ledger"), activeId, runtimes)).toBe(false);
    expect(codeFolderAsleep(node("atlas"), activeId, runtimes)).toBe(true);
    expect(codeSleepVerdict(node("ledger"), activeId, false, runtimes)).toBe("working");
    expect(codeSleepVerdict(node("atlas"), activeId, false, runtimes)).toBe("asleep");
    expect(codeSleepVerdict(node("orbit"), activeId, false, runtimes)).toBe("allowed");
    expect(codeSleepVerdict(node("orbit"), activeId, true, runtimes)).toBe("working");
  });
});
