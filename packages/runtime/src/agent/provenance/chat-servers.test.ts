import { describe, expect, it } from "vitest";
import { UntrustedContentLedger } from "./untrusted-content-ledger.js";

const PAGE = '<li class="note"><b>Person 7</b> Note 7 about the garden shed and the keys</li>';

/** How the answer to `ask` is classed after the chat ran `before`. */
function classAfter(before: string, ask: string): string {
  const ledger = new UntrustedContentLedger("chat-a");
  const run = (command: string) =>
    ledger.noteToolResultFlow("shell_exec", JSON.stringify({ command }), PAGE).provenanceClass;
  run(before);
  return run(ask);
}

describe("a server an earlier line of the chat left running", () => {
  it("answers as the project itself", () => {
    const ask = 'for p in 1 2; do curl -s "http://127.0.0.1:8100/index.php?p=$p"; done';
    for (const start of [
      "cd site\nphp -d display_errors=1 -S 127.0.0.1:8100 router.php > ../server.log 2>&1 &\nsleep 1",
      "node server.js --port=8100 & echo $! > server.pid",
      "python3 -m http.server 8100 &"
    ]) {
      expect(classAfter(start, ask), start).toBe("neutral_conduit");
    }
  });

  it("does not vouch for another port, another host or a server that hands on foreign text", () => {
    const php = "php -S 127.0.0.1:8100 router.php &";
    for (const [before, ask] of [
      [php, "curl -s http://127.0.0.1:9200/"],
      [php, "curl -s http://example.com:8100/"],
      [php, "curl -sL http://127.0.0.1:8100/"],
      [php, "curl -s http://127.0.0.1:8100/ https://example.com/"],
      ["php -S 127.0.0.1:8100 router.php", "curl -s http://127.0.0.1:8100/"],
      ["node server.js --port=$PORT &", "curl -s http://127.0.0.1:8100/"],
      ["ssh -N -L 8100:intranet.example:80 host.example &", "curl -s http://127.0.0.1:8100/"]
    ] as const) {
      expect(classAfter(before, ask), `${before} | ${ask}`).toBe("untrusted_origin");
    }
  });
});
