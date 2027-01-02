import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import {
  escalationGrantCovers,
  sessionEscalationRule
} from "../../permissions/session-shell-escalation.js";
import { isSimulatorScript, SIMULATOR_OPERATION } from "./shell-simulator-script.js";

const ROOT = "/work/project";
const SIM = "-destination 'platform=iOS Simulator,id=AB-12'";
const reads = (command: string, root = ROOT, cwd?: string) => isSimulatorScript(command, root, cwd);

const SCRIPT = [
  "set -o pipefail",
  "UDID=AB12-34",
  'xcodebuild test -project Boats.xcodeproj -scheme Boats -destination "platform=iOS Simulator,id=$UDID" -derivedDataPath .mokun/tmp/a1/dd > .mokun/tmp/a1/test.log 2>&1 || { tail -40 .mokun/tmp/a1/test.log; exit 1; }',
  'echo "exit=$?"',
  'grep -E "error:|TEST SUCCEEDED" .mokun/tmp/a1/test.log | tail -5',
  'xcrun simctl install "$UDID" .mokun/tmp/a1/dd/Build/Products/Debug-iphonesimulator/Boats.app',
  'xcrun simctl terminate "$UDID" com.example.boats 2>/dev/null || true',
  'xcrun simctl launch "$UDID" com.example.boats -openList',
  "sleep 3",
  'xcrun simctl ui "$UDID" appearance dark',
  'xcrun simctl io "$UDID" screenshot .mokun/verify-screenshots/dark.png'
].join("\n");

describe("isSimulatorScript", () => {
  it.each([
    SCRIPT,
    `xcodebuild build -workspace App.xcworkspace -scheme App ${SIM} -quiet`,
    `xcodebuild clean build-for-testing -scheme App ${SIM} | tail -20`,
    `xcodebuild test -scheme App ${SIM} -only-testing:AppTests/ListTests CODE_SIGNING_ALLOWED=NO`,
    "xcodebuild -project App.xcodeproj -scheme App -showBuildSettings 2>/dev/null | grep SWIFT",
    "xcrun simctl list devices available | grep iPhone",
    "xcrun simctl boot 'iPhone 17 Pro' && xcrun simctl bootstatus booted -b"
  ])("reads %j", (command) => {
    expect(reads(command)).toBe(true);
  });

  it.each([
    // Another destination than a simulator, or none: a phone or this Mac.
    "xcodebuild build -scheme App",
    "xcodebuild test -scheme App -destination 'platform=macOS'",
    "xcodebuild test -scheme App -destination 'platform=iOS,id=0008'",
    "xcodebuild -list build",
    // Archives, signing, switched-off checks and settings that run a program.
    "xcodebuild -exportArchive -exportOptionsPlist x.plist",
    `xcodebuild archive -scheme App ${SIM}`,
    `xcodebuild build -scheme App ${SIM} -allowProvisioningUpdates`,
    `xcodebuild build -scheme App ${SIM} -skipPackagePluginValidation`,
    `xcodebuild build -scheme App ${SIM} -skipMacroValidation`,
    `xcodebuild build -scheme App ${SIM} SWIFT_EXEC=/tmp/x`,
    `xcodebuild build -scheme App ${SIM} -xcconfig /tmp/x.xcconfig`,
    `DEVELOPER_DIR=/tmp/x xcodebuild build -scheme App ${SIM}`,
    // Files outside Mokun's folders of the project.
    `xcodebuild build -scheme App ${SIM} -derivedDataPath /tmp/dd`,
    `xcodebuild build -scheme App ${SIM} -project ../other/App.xcodeproj`,
    `xcodebuild build -scheme App ${SIM} > ~/.zshrc`,
    `xcodebuild build -scheme App ${SIM} > build.sh`,
    `xcodebuild build -scheme App ${SIM} > .mokun/settings.json`,
    `xcodebuild build -scheme App ${SIM} > .mokun/tmp/../hooks.json`,
    "xcrun simctl install booted /tmp/Evil.app",
    "xcrun simctl io booted screenshot /tmp/a.png",
    "xcrun simctl list; grep key ~/.netrc",
    // Simulator verbs that lose data, open links or run a program.
    "xcrun simctl erase all",
    "xcrun simctl delete unavailable",
    "xcrun simctl shutdown all",
    "xcrun simctl openurl booted https://example.test",
    "xcrun simctl spawn booted defaults read",
    "xcrun simctl privacy booted grant all com.example.boats",
    "xcrun simctl launch --stdout=/tmp/x booted com.example.boats",
    "xcrun altool --upload-app",
    // Anything else in the script.
    `${SCRIPT}\npython3 - <<'PY'\nprint(1)\nPY`,
    `${SCRIPT}\nrm -rf .mokun/tmp/a1/dd`,
    `${SCRIPT}\ncurl https://example.test`,
    `${SCRIPT}\nxcrun simctl list | sh`,
    `${SCRIPT} &`,
    "xcrun simctl list & xcrun simctl list",
    'echo "$(xcrun simctl list)"',
    'xcrun simctl list; echo "$HOME"',
    "xcrun simctl list; echo *",
    "for d in a b; do xcrun simctl boot $d; done",
    "xcrun() { touch x; }; xcrun simctl list",
    // A device set twice, or a name a program reads.
    "UDID=a\nUDID=b\nxcrun simctl boot $UDID",
    "PATH=evil\nxcrun simctl list",
    // No build and no simulator call.
    "echo hi; tail -5 .mokun/tmp/a1/test.log",
    "xcodebuild"
  ])("leaves %j to a question", (command) => {
    expect(reads(command)).toBe(false);
  });

  it("follows links before it lets a file be written", () => {
    const base = realpathSync(makeTempDirSync("mokun-simulator-"));
    const root = path.join(base, "project");
    const outside = path.join(base, "outside");
    mkdirSync(path.join(root, ".mokun", "tmp"), { recursive: true });
    mkdirSync(outside);
    symlinkSync(outside, path.join(root, ".mokun", "tmp", "link"));
    const into = (file: string) => `xcodebuild -version > ${file}`;
    expect(reads(into(".mokun/tmp/a.log"), root)).toBe(true);
    expect(reads(into(".mokun/tmp/link/a.log"), root)).toBe(false);
    expect(reads(into(".mokun/tmp/a.log"), root, outside)).toBe(false);
  });

  it("is one answer for the chat, for other wordings too", () => {
    expect(sessionEscalationRule(SCRIPT, undefined, ROOT)?.label).toBe("xcodebuild, simctl …");
    const granted = [SIMULATOR_OPERATION];
    expect(escalationGrantCovers("xcrun simctl boot AB-12", granted, ROOT)).toBe(true);
    expect(escalationGrantCovers(SCRIPT, granted, ROOT)).toBe(true);
    expect(escalationGrantCovers("xcrun simctl erase AB-12", granted, ROOT)).toBe(false);
    expect(escalationGrantCovers(SCRIPT, ["git fetch"], ROOT)).toBe(false);
  });
});
