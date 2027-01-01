import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { getShellManager, killAllShellTasks } from "../../tools/shell/shell-task-registry.js";
import { UntrustedContentLedger } from "./untrusted-content-ledger.js";

const PAGE = '<li class="note"><b>Person 7</b> Note 7 about the garden shed and the keys</li>';
const SERVE = "php -S 127.0.0.1:8100 router.php & sleep 1; ";

/** How the answer to `ask` is classed after the chat ran `before`. */
function classAfter(before: string, ask: string, root?: string): string {
  const ledger = new UntrustedContentLedger("chat-a");
  const run = (command: string) =>
    ledger.noteToolResultFlow("shell_exec", JSON.stringify({ command }), PAGE, root)
      .provenanceClass;
  run(before);
  return run(ask);
}

describe.runIf(process.platform === "darwin")("a server an earlier line left running", () => {
  afterEach(() => void killAllShellTasks());

  it("answers as the project itself, and no other port does", async () => {
    const root = makeTempDirSync("mokun-chat-servers-");
    const manager = getShellManager(root);
    writeFileSync(
      path.join(root, "server.cjs"),
      "require('http').createServer().listen(0,'127.0.0.1',function(){console.error(this.address().port)})"
    );
    const task = manager.start(
      `"${process.execPath}" server.cjs > /dev/null 2> port.txt & while ! [ -s port.txt ]; do sleep 0.05; done; cat port.txt`,
      20_000,
      {
        origin: "exec",
        escalate: true,
        owner: { orchestrator: {}, submit: {}, sessionId: "chat-a" }
      }
    );
    await new Promise<void>((resolve) => void manager.whenSettled(task.id, () => resolve()));
    const port = Number(task.output.trim());
    expect(port).toBeGreaterThan(0);
    const ask = (at: number) => `for p in 1 2; do curl -s "http://127.0.0.1:${at}/?p=$p"; done`;
    expect(classAfter("ls", ask(port), root)).toBe("neutral_conduit");
    expect(classAfter("ls", ask(port === 9200 ? 9201 : 9200), root)).toBe("untrusted_origin");
  });
});

describe("files a call saved", () => {
  it("never marks /dev/null, which most later lines name too", () => {
    expect(
      classAfter(
        'curl -s -o /dev/null -w "%{http_code}" https://example.com/',
        "ls -la build 2>/dev/null"
      )
    ).toBe("neutral_conduit");
  });

  it("marks what came from outside, and not what the project's own server sent", () => {
    expect(classAfter(`${SERVE}curl -s http://127.0.0.1:8100/ > page.html`, "cat page.html")).toBe(
      "neutral_conduit"
    );
    for (const [before, ask] of [
      ["curl -s https://example.com/ -o page.html", "cat page.html"],
      [
        `${SERVE}curl -s http://127.0.0.1:8100/; curl -s https://example.com/ -o page.html`,
        "cat page.html"
      ],
      [
        `${SERVE}curl -s http://127.0.0.1:8100/; git clone https://example.com/a/kit.git`,
        "cat kit/README.md"
      ]
    ] as const) {
      expect(classAfter(before, ask), before).toBe("untrusted_origin");
    }
  });
});
