/** The prompt and the keys that work outside a box. */

import { isKeyRelease, Key, matchesKey, type TUI, type TuiAltScreen } from "@earendil-works/pi-tui";

import type { App } from "./app.js";
import { droppedFiles, pasteClipboard, takeDropped } from "./attach.js";
import { cycleMode } from "./commands/chat.js";
import { commands, palette, runCommand } from "./commands/index.js";
import { queueActions, steerNext } from "./commands/queue.js";
import { records, str } from "./commands/values.js";
import { editOutside, ownEditor } from "./external-editor.js";
import { isEmptyChat, send, type Session } from "./session.js";
import { createCompletion } from "./ui/complete.js";
import { PromptBox } from "./ui/prompt.js";
import { promptFacts } from "./ui/prompt-facts.js";
import { editorTheme } from "./ui/theme.js";

/** Window for the second ctrl+c. @provenance design */
const QUIT_AGAIN_MS = 1_500;

export function createPrompt(session: Session): PromptBox {
  const { app } = session;
  const prompt = new PromptBox(app.tui, editorTheme, { paddingX: 0, autocompleteMaxVisible: 8 });
  prompt.facts = promptFacts(app, () => isEmptyChat(app), queueActions(app));
  prompt.setAutocompleteProvider(
    createCompletion({
      commands: () => [
        ...commands().map(({ name, description }) => ({ name, description })),
        ...session.runtimeList.map((entry) => ({
          name: str(entry.id),
          description: str(entry.detail)
        }))
      ],
      files: async (query) => {
        const result = await app.call("searchWorkspaceFiles", { query, limit: 20 });
        return records(result, "results").map((hit) => str(hit.path));
      }
    })
  );
  prompt.onSubmit = (text) => {
    // An emptied text is an answer too while one is being edited; the runtime decides about it.
    if (!text.trim() && !app.draft.editing) return steerNext(app);
    if (text.trim()) prompt.addToHistory(text);
    (app.tui as TuiAltScreen).scrollToBottom();
    app.attempt(async () => {
      try {
        await send(session, text);
      } catch (error) {
        // What was not sent is not lost, unless the person already types the next thing.
        if (!prompt.getText()) prompt.setText(text);
        throw error;
      }
    });
  };
  app.prompt = prompt;
  return prompt;
}

function openPalette(session: Session, prompt: PromptBox): void {
  palette(
    session.app,
    session.runtimeList.map((entry) => ({
      name: str(entry.id),
      hint: str(entry.label),
      run: () => prompt.setText(`/${str(entry.id)} `)
    }))
  );
}

function command(app: App, name: string): void {
  const entry = commands().find((candidate) => candidate.name === name);
  if (entry) runCommand(app, entry);
}

/** Escape means the nearest thing it can end: an edit, then the run. */
function escape(app: App, prompt: PromptBox): boolean {
  if (prompt.isShowingAutocomplete()) return false;
  if (app.draft.editing) {
    app.endEdit();
    return true;
  }
  if (app.view().stream.scalars.generating !== true) return false;
  app.attempt(() => app.call("cancel"), "Stopped");
  return true;
}

function editInEditor(tui: TUI, app: App, prompt: PromptBox): void {
  const editor = ownEditor();
  if (!editor) {
    return app.say("No editor is set. Put one in $EDITOR, such as: export EDITOR=nano");
  }
  const text = editOutside(tui, editor, prompt.getExpandedText());
  if (text === null) app.say("The editor ended with an error; the message is unchanged");
  else prompt.setText(text);
}

/** Runs what a key means outside a box; false leaves it to the prompt. */
function act(session: Session, prompt: PromptBox, data: string): boolean {
  const { app } = session;
  const dropped = droppedFiles(data);
  if (dropped.length) app.attempt(() => takeDropped(app, dropped));
  else if (matchesKey(data, Key.ctrl("v"))) app.attempt(() => pasteClipboard(app));
  else if (matchesKey(data, Key.shift("tab"))) cycleMode(app);
  else if (matchesKey(data, Key.ctrl("p"))) openPalette(session, prompt);
  else if (matchesKey(data, Key.ctrl("s"))) command(app, "sessions");
  else if (matchesKey(data, Key.ctrl("t"))) command(app, "settings");
  else if (matchesKey(data, Key.ctrl("g"))) editInEditor(app.tui, app, prompt);
  else if (matchesKey(data, Key.ctrl("o"))) app.folds.toggleAll();
  else if (matchesKey(data, Key.ctrl("b"))) command(app, "sidebar");
  else if (matchesKey(data, Key.ctrl("j"))) prompt.insertTextAtCursor("\n");
  else if (matchesKey(data, Key.escape)) return escape(app, prompt);
  else return false;
  return true;
}

export function bindKeys(session: Session, prompt: PromptBox, quit: () => void): void {
  const { app } = session;
  let lastInterrupt = 0;
  const interrupt = () => {
    if (app.hasOverlay()) app.dismissTop();
    else if (prompt.getText()) prompt.setText("");
    else if (Date.now() - lastInterrupt < QUIT_AGAIN_MS) quit();
    else {
      // Only this press arms the quit: closing a box must not leave quit one key away.
      lastInterrupt = Date.now();
      app.say("Press ctrl+c again to quit");
    }
  };
  app.tui.addInputListener((data) => {
    if (isKeyRelease(data)) return undefined;
    if (matchesKey(data, Key.ctrl("c"))) interrupt();
    else if (app.hasOverlay()) return undefined;
    else if (!act(session, prompt, data)) {
      app.lastTyped = Date.now();
      return undefined;
    }
    app.refresh();
    return { consume: true };
  });
}
