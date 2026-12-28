import { describe, expect, it } from "vitest";

import type { AgentState } from "../contracts/agent-state.js";
import {
  resolvePermissionAskPreflight,
  type PermissionAskPreflightInput,
  type PermissionAskPrompt
} from "../agent/permission/permission-ask-policy.js";
import { evaluatePathBoundary } from "../agent/policy/path-boundary-policy.js";
import {
  permissionCardPhrases,
  renderPermissionCard
} from "../agent/presentation/permission-card.js";
import { localizeStateSnapshot, snapshotDisplayPhrases } from "./localized-state.js";
import type { StateSnapshot } from "./state-snapshot-types.js";

function ask(
  toolName: string,
  args: Record<string, unknown>,
  extra: Partial<PermissionAskPreflightInput> = {}
): PermissionAskPrompt {
  const verdict = resolvePermissionAskPreflight({
    toolName,
    toolArgumentsJson: JSON.stringify(args),
    askReason: "",
    workspaceRoot: "/w/proj",
    osSandboxActive: false,
    shellAutoApprove: false,
    allowedCommands: [],
    ...extra
  });
  if (verdict.kind !== "ask") throw new Error(`expected an ask, got ${verdict.kind}`);
  return verdict.prompt;
}

/** The dialog as a client of `locale` sees it (the broadcaster projects `reason`, never `phrases`). */
function shown(prompt: PermissionAskPrompt, locale: string) {
  const wire = {
    toolCallId: "c1",
    toolName: prompt.toolName,
    reason: prompt.displayReason,
    ...(prompt.safetyWarning ? { safetyWarning: prompt.safetyWarning } : {})
  };
  const shared = { uiLocale: "en", messages: [], pendingPermission: wire };
  return localizeStateSnapshot(shared as unknown as StateSnapshot, locale, undefined, {
    pendingPermission: {
      reason: prompt.displayReasonPhrase,
      ...(prompt.safetyWarningPhrase ? { safetyWarning: prompt.safetyWarningPhrase } : {})
    }
  }).pendingPermission;
}

const PAGE = { url: "https://example.com/cart?token=1", tabs: [] };

describe("permission dialog text per UI language", () => {
  it("keeps the base reason byte for byte", () => {
    const prompt = ask(
      "browser",
      { action: "click", target: { text: "Buy" } },
      { browserPage: PAGE }
    );
    expect(prompt.displayReason).toBe(
      "Click the text “Buy”\non example.com/cart\n\n“Allow” covers example.com for the rest of this chat."
    );
    expect(shown(prompt, "en")?.reason).toBe(prompt.displayReason);
  });

  it("describes a browser action in the connection's language", () => {
    const prompt = ask(
      "browser",
      { action: "type", value: "hi", submit: true, target: { role: "textbox", name: "Search" } },
      { browserPage: PAGE }
    );
    expect(shown(prompt, "de")?.reason).toBe(
      "„hi“ in textbox „Search“ eingeben, dann Enter drücken\nauf example.com/cart\n\n„Immer“ erlaubt dem Agenten auf dieser Seite auch Klicks, Eingaben und Skripte auf example.com.\n\n„Erlauben“ gilt für example.com im ganzen Chat."
    );
    expect(shown(prompt, "ja")?.reason).toBe(
      "textbox「Search」に「hi」と入力、その後 Enter を押す\nページ：example.com/cart\n\nこのサイトで「常に」を選ぶと、エージェントは example.com でクリック、入力、スクリプトの実行もできるようになります。\n\n「許可」すると、このチャットの間は example.com で再確認しません。"
    );
  });

  it("keeps a command as data and translates only the sandbox prefix", () => {
    const plain = ask("shell_exec", { command: "rm -rf build" });
    expect(shown(plain, "fr")?.reason).toBe("rm -rf build");
    const escalated = ask("shell_exec", { command: "npm test", escalate: true });
    expect(escalated.displayReason).toBe("leave OS sandbox: npm test");
    expect(shown(escalated, "es")?.reason).toBe("salir de la sandbox del sistema: npm test");
  });

  it("warns about a flagged command in the connection's language", () => {
    const prompt = ask("shell_exec", { command: "git reset --hard" });
    expect(prompt.safetyWarning).toBe(
      "DESTRUCTIVE: this command performs a discards uncommitted work and cannot be undone."
    );
    expect(shown(prompt, "en")?.safetyWarning).toBe(prompt.safetyWarning);
    expect(shown(prompt, "de")?.safetyWarning).toBe(
      "DESTRUKTIV: Verwerfen nicht committeter Arbeit – lässt sich nicht rückgängig machen."
    );
    const secret = ask("shell_exec", { command: "cat ~/.ssh/id_rsa" });
    expect(shown(secret, "fr")?.safetyWarning).toBe(
      "Attention\u00a0: cette commande lit un fichier d’identifiants (EN DEHORS du dossier du projet). La valeur se retrouverait dans le contexte du modèle."
    );
  });

  it("shows a path-boundary ask through its verdict's phrase", () => {
    const boundary = evaluatePathBoundary({
      path: "/tmp/out.txt",
      toolName: "write_file",
      workspaceRoot: "/w/proj"
    });
    expect(boundary.decision).toBe("ask");
    const prompt = ask(
      "write_file",
      { path: "/tmp/out.txt", content: "x" },
      {
        askReason: boundary.message,
        ...(boundary.messagePhrase ? { askReasonPhrase: boundary.messagePhrase } : {}),
        rememberPathPrefix: "/tmp/"
      }
    );
    expect(prompt.displayReason).toBe(boundary.message);
    expect(shown(prompt, "zh-Hans")?.reason).toBe(
      "`write_file` 想在项目文件夹之外写入（`/tmp/out.txt`）。这需要你的确认。"
    );
  });

  it("keeps an ask reason whose phrase no longer renders it", () => {
    const boundary = evaluatePathBoundary({
      path: "/tmp/out.txt",
      toolName: "write_file",
      workspaceRoot: "/w/proj"
    });
    const prompt = ask(
      "write_file",
      { path: "/tmp/out.txt" },
      {
        askReason: "a reason from elsewhere",
        ...(boundary.messagePhrase ? { askReasonPhrase: boundary.messagePhrase } : {}),
        rememberPathPrefix: "/tmp/"
      }
    );
    expect(shown(prompt, "de")?.reason).toBe("a reason from elsewhere");
  });

  it("hands each language one localized dialog and reads the phrases from the store", () => {
    const prompt = ask("shell_stdin", { task_id: "t", input: "y" });
    const wire = { toolCallId: "c1", toolName: "shell_stdin", reason: prompt.displayReason };
    const phrases = { reason: prompt.displayReasonPhrase };
    const render = () =>
      localizeStateSnapshot(
        { uiLocale: "en", messages: [], pendingPermission: wire } as unknown as StateSnapshot,
        "de",
        undefined,
        { pendingPermission: phrases }
      ).pendingPermission;
    expect(render()?.reason).toBe("Shell-Aufgabe stdin · t · hängt Zeilenumbruch an: y");
    expect(render()).toBe(render());
    const state = { pendingPermission: { ...wire, phrases } } as unknown as AgentState;
    expect(snapshotDisplayPhrases(state).pendingPermission).toMatchObject(phrases);
  });

  it("shows the dialog's title and scopes in each connection's language", () => {
    const ask = {
      toolCallId: "c1",
      toolName: "workspace_write",
      reason: "write a file",
      rememberPathPrefix: "/data/out",
      resolve: () => undefined
    } as unknown as NonNullable<AgentState["pendingPermission"]>;
    const wire = {
      toolCallId: "c1",
      toolName: "workspace_write",
      reason: "write a file",
      safetyLevel: "secret_write",
      safetyWarning: "Writes a secret",
      presentation: renderPermissionCard(permissionCardPhrases(ask))
    };
    const { pendingPermission: phrases } = snapshotDisplayPhrases({
      pendingPermission: ask
    } as unknown as AgentState);
    const localized = localizeStateSnapshot(
      { uiLocale: "en", messages: [], pendingPermission: wire } as unknown as StateSnapshot,
      "de",
      undefined,
      { pendingPermission: phrases }
    ).pendingPermission;
    expect(wire.presentation.title).toBe("Write outside the project");
    expect(localized?.presentation.title).toBe("Schreiben außerhalb des Projekts");
    expect(localized?.presentation.alwaysOptions[0]).toMatchObject({
      label: "Alles in /data/out",
      value: "/data/out"
    });
    expect(localized?.presentation).toMatchObject({
      canAllow: false,
      refused: true,
      flagged: true
    });
  });

  it("keeps the diff when it rewords the dialog", () => {
    const parked = {
      toolCallId: "c1",
      toolName: "workspace_replace",
      reason: "edit a file",
      diff: "--- a.txt\n+++ a.txt\n@@ -1,1 +1,1 @@\n-one\n+uno",
      resolve: () => undefined
    } as unknown as NonNullable<AgentState["pendingPermission"]>;
    const wire = {
      toolCallId: "c1",
      toolName: "workspace_replace",
      reason: "edit a file",
      presentation: {
        ...renderPermissionCard(permissionCardPhrases(parked)),
        diff: parked.diff
      }
    };
    const localized = localizeStateSnapshot(
      { uiLocale: "en", messages: [], pendingPermission: wire } as unknown as StateSnapshot,
      "de",
      undefined,
      snapshotDisplayPhrases({ pendingPermission: parked } as unknown as AgentState)
    ).pendingPermission;
    expect(localized?.presentation.diff).toBe(parked.diff);
  });
});
