// @vitest-environment jsdom
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { BackgroundTaskItem } from "../../domain/background-task.js";
import { RunLogPanel } from "./RunLogPanel.js";
import { Inspector } from "./Inspector.js";
import {
  NO_TASKS,
  runningTaskCount,
  useBackgroundTasks,
  type BackgroundTaskApi
} from "./use-background-tasks.js";

describe("RunLogPanel", () => {
  it("says there are no background commands, with the count of running ones in the header", () => {
    render(<RunLogPanel mode="light" />);
    expect(screen.getByText("0 running")).toBeDefined();
    expect(screen.getByText("No background commands")).toBeDefined();
    expect(
      screen.getByText("Commands the agent starts in the background appear here.")
    ).toBeDefined();
  });
});

function backgroundTask(overrides: Partial<BackgroundTaskItem> = {}): BackgroundTaskItem {
  return {
    taskId: "m1",
    command: "npm run dev",
    status: "running",
    origin: "start",
    startedAtMs: Date.now() - 65_000,
    endedAtMs: null,
    pid: 4242,
    exitCode: null,
    signal: null,
    pty: false,
    stoppedByUser: false,
    sessionId: null,
    ...overrides
  };
}

function taskApiStub(items: BackgroundTaskItem[]): BackgroundTaskApi & { killed: string[] } {
  const killed: string[] = [];
  return {
    killed,
    list: vi.fn(async () => items),
    read: vi.fn(async () => "listening on 3000\n"),
    kill: vi.fn(async (taskId: string) => {
      killed.push(taskId);
    })
  };
}

function PanelWithTasks({ api }: { api: BackgroundTaskApi }) {
  const background = useBackgroundTasks(api);
  return <RunLogPanel mode="light" background={background} />;
}

describe("RunLogPanel background tasks", () => {
  it("lists model tasks with kill, and hides the terminal lane", async () => {
    const api = taskApiStub([
      backgroundTask(),
      backgroundTask({ taskId: "e1", origin: "exec", command: "python -m http.server", pid: 5151 }),
      backgroundTask({ taskId: "i1", origin: "inspector", command: "vim notes.md" })
    ]);
    render(<PanelWithTasks api={api} />);

    expect(await screen.findByText("npm run dev")).toBeDefined();
    expect(screen.getByText("python -m http.server")).toBeDefined();
    expect(screen.queryByText("vim notes.md")).toBeNull();
    expect(screen.getByText("pid 4242")).toBeDefined();
    expect(screen.getByText("2 running")).toBeDefined();
    expect(screen.queryByText("No background commands")).toBeNull();
  });

  it("names the chat of a command from another chat only", () => {
    const background = {
      ...NO_TASKS,
      tasks: [
        backgroundTask({ sessionId: "open" }),
        backgroundTask({ taskId: "m2", command: "npm run docs", sessionId: "other" })
      ]
    };
    const titleOf = (id: string) => (id === "other" ? "Write the manual" : null);
    render(<RunLogPanel mode="light" background={background} otherChatTitle={titleOf} />);
    expect(screen.getAllByText("Write the manual")).toHaveLength(1);
    expect(screen.getByText("Write the manual").parentElement?.textContent).toContain(
      "npm run docs"
    );
  });

  it("opens and closes what a task printed", async () => {
    render(<PanelWithTasks api={taskApiStub([backgroundTask()])} />);
    fireEvent.click(await screen.findByTitle("Show output"));
    expect(await screen.findByText("listening on 3000")).toBeDefined();
    fireEvent.click(screen.getByTitle("Hide output"));
    expect(screen.queryByText("listening on 3000")).toBeNull();
  });

  it("kills a task from the row and refreshes the list", async () => {
    const items = [backgroundTask()];
    const api = taskApiStub(items);
    api.kill = vi.fn(async (taskId: string) => {
      api.killed.push(taskId);
      items[0] = backgroundTask({ status: "killed", stoppedByUser: true, endedAtMs: Date.now() });
    });
    render(<PanelWithTasks api={api} />);
    await screen.findByText("npm run dev");

    fireEvent.click(screen.getByLabelText("Stop this background task"));

    await waitFor(() => expect(api.killed).toEqual(["m1"]));
    await waitFor(() => expect(screen.queryByLabelText("Stop this background task")).toBeNull());
    expect(screen.getByText("Stopped by you")).toBeDefined();
  });

  it("keeps the last list when a poll fails and says so", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const api = taskApiStub([backgroundTask()]);
      render(<PanelWithTasks api={api} />);
      await screen.findByText("npm run dev");

      api.list = vi.fn(async () => null);
      await vi.advanceTimersByTimeAsync(4_100);

      expect(await screen.findByText("Could not list background tasks")).toBeDefined();
      expect(screen.getByText("npm run dev")).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the runtime's newest-first order", async () => {
    const api = taskApiStub([
      backgroundTask({ taskId: "new", command: "echo newer" }),
      backgroundTask({ taskId: "old", command: "echo older" })
    ]);
    render(<PanelWithTasks api={api} />);
    await screen.findByText("echo newer");
    const rows = screen.getAllByText(/^echo /).map((node) => node.textContent);
    expect(rows).toEqual(["echo newer", "echo older"]);
  });

  it("surfaces a kill failure without dropping the row", async () => {
    const api = taskApiStub([backgroundTask()]);
    api.kill = vi.fn(async () => {
      throw new Error("gone");
    });
    render(<PanelWithTasks api={api} />);
    await screen.findByText("npm run dev");

    fireEvent.click(screen.getByLabelText("Stop this background task"));

    expect(await screen.findByText("Could not stop the task")).toBeDefined();
    expect(screen.getByText("npm run dev")).toBeDefined();
  });
});

describe("Background slot facts from the live task list", () => {
  function Slot({ api }: { api: BackgroundTaskApi }) {
    const background = useBackgroundTasks(api);
    return (
      <Inspector
        mode="light"
        surface="chat"
        availability={{
          folderAvailable: false,
          gitAvailable: false,
          agentsAvailable: false,
          runLogAvailable: background.tasks.length > 0
        }}
        activePanel="runlog"
        onSelectPanel={() => {}}
        panels={{
          overview: <div>overview</div>,
          agents: <div>agents</div>,
          folder: <div>folder</div>,
          changes: <div>changes</div>,
          runlog: <div>runlog</div>
        }}
        unread={{}}
        badges={{ runlog: runningTaskCount(background.tasks) }}
      />
    );
  }

  const runlogSlot = () =>
    screen.queryAllByRole("tab").find((tab) => tab.getAttribute("data-slot") === "runlog");

  it("offers the slot and counts a server that started in an earlier turn", async () => {
    render(
      <Slot
        api={taskApiStub([
          backgroundTask(),
          backgroundTask({ taskId: "d", status: "completed", endedAtMs: 1 }),
          backgroundTask({ taskId: "i", origin: "inspector" })
        ])}
      />
    );
    await waitFor(() => expect(runlogSlot()).toBeDefined());
    expect(runlogSlot()?.textContent).toContain("1");
  });

  it("omits the slot with no listed task", async () => {
    const api = taskApiStub([]);
    render(<Slot api={api} />);
    await waitFor(() => expect(api.list).toHaveBeenCalled());
    expect(runlogSlot()).toBeUndefined();
  });
});

describe("useBackgroundTasks cadence", () => {
  function Probe({
    api,
    active,
    onRender
  }: {
    api: BackgroundTaskApi;
    active: boolean;
    onRender: () => void;
  }) {
    useBackgroundTasks(api, "", active);
    // A commit, not a render call: React may call a component once more before it bails out.
    useEffect(() => {
      onRender();
    });
    return null;
  }

  it("does not re-render for a poll that returns the same list", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const api = taskApiStub([backgroundTask()]);
      let renders = 0;
      render(<Probe api={api} active onRender={() => (renders += 1)} />);
      await waitFor(() => expect(api.list).toHaveBeenCalledTimes(1));
      await vi.advanceTimersByTimeAsync(100);
      const settled = renders;
      await vi.advanceTimersByTimeAsync(12_100);
      expect(api.list).toHaveBeenCalledTimes(4);
      expect(renders).toBe(settled);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not poll while inactive", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const api = taskApiStub([backgroundTask()]);
      render(<Probe api={api} active={false} onRender={() => {}} />);
      await vi.advanceTimersByTimeAsync(9_000);
      expect(api.list).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the last list when a poll rejects, without an unhandled rejection", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const api = taskApiStub([backgroundTask()]);
      api.list = vi.fn(async () => {
        throw new Error("not connected");
      });
      render(<PanelWithTasks api={api} />);
      expect(await screen.findByText("Could not list background tasks")).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
