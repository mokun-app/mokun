import { describe, expect, it } from "vitest";

import { RefusedCommands } from "./refused-commands.js";

const no = { allowed: false, code: "user_denied" } as const;
function after(refused: string): (command: string) => boolean {
  const commands = new RefusedCommands();
  commands.noteAnswer(refused, no);
  return (command) => commands.covers(command);
}

describe("RefusedCommands", () => {
  it.each([
    ["rm -rf build && make all", "rm -r ./build/"],
    ["rm -rf build", 'bash -c "rm -rf build"'],
    ["rm -rf build dist", "cd app; rm -rf build"],
    ["git push origin main", "git push --force origin main"],
    ["make", "make -j4"],
    [
      "xcodebuild clean build -project Boats.xcodeproj -scheme Boats -derivedDataPath out/a",
      "xcodebuild build -project Boats.xcodeproj -scheme Boats -derivedDataPath out/b | tail -3"
    ],
    [
      "python3 - <<'PY'\nimport shutil\nshutil.rmtree('data')\nprint('gone')\nPY",
      "python3 - <<'PY'\nimport shutil\nshutil.rmtree('data')\nPY"
    ]
  ])("after a no to %j it covers %j", (refused, command) => {
    expect(after(refused)(command)).toBe(true);
  });

  it.each([
    ["cd app && git push origin main", "cd app && git status"],
    ["git push origin main", "git fetch origin"],
    ["git push origin main", "git commit -m 'Add boats'"],
    ["rm -rf build", "rm -rf dist"],
    ["rm -rf build", "ls build"],
    ["npm install left", "npm install right"],
    ["make", "make test"],
    ["python3 - <<'PY'\nwipe()\nPY", "python3 - <<'PY'\nprint(1)\nPY"],
    ["cat build.log | grep error", "cat build.log | grep error"]
  ])("after a no to %j it leaves %j alone", (refused, command) => {
    expect(after(refused)(command)).toBe(false);
  });

  it("holds for the file tool as for rm, however the path is spelled", () => {
    const commands = new RefusedCommands();
    commands.noteAnswer("cd app && rm -rf src/old && make", no);
    expect(commands.coversRemoval(["/work/app/src/old"])).toBe(true);
    expect(commands.coversRemoval(["src/old/a.ts"])).toBe(true);
    expect(commands.coversRemoval(["src/older", "Makefile"])).toBe(false);

    commands.noteRemoval(["src/old"], { allowed: true });
    expect(commands.coversRemoval(["src/old"])).toBe(false);
    commands.noteRemoval(["src/new.ts"], no);
    expect(commands.covers("rm -f src/new.ts")).toBe(true);
  });

  it("ends when the user writes, allows it, or never answered", () => {
    const commands = new RefusedCommands();
    commands.noteAnswer("rm -rf build", no);
    commands.userWrote();
    expect(commands.covers("rm -rf build")).toBe(false);

    commands.noteAnswer("rm -rf build", no);
    commands.noteAnswer("rm -r build", { allowed: true });
    expect(commands.covers("rm -rf build")).toBe(false);

    commands.noteAnswer("rm -rf build", { allowed: false, code: "cancelled" });
    commands.noteAnswer("rm -rf build", { allowed: false, code: "needs_user_approval" });
    expect(commands.covers("rm -rf build")).toBe(false);
  });
});
