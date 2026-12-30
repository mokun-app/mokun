/** The prompt and the keys that work outside a box. */

import { isKeyRelease, Key, matchesKey, type TUI, type TuiAltScreen } from "@earendil-works/pi-tui";

import type { App } from "./app.js";
import { droppedFiles, pasteClipboard, takeDropped } from "./attach.js";
import { cycleMode } from "./commands/chat.js";
import { commands, namesOf, palette, paletteEntry, runCommand } from "./commands/index.js";
import { editLastQueued, queueActions, steerNext } from "./commands/queue.js";
import { records, str } from "./commands/values.js";
import { stopRun } from "./dialogs.js";
import { editOutside, ownEditor } from "./external-editor.js";
import { isEmptyChat, send, type Session } from "./session.js";
import { createCompletion } from "./ui/complete.js";
import { PromptBox } from "./ui/prompt.js";
import { promptFacts } from "./ui/prompt-facts.js";
import { editorTheme } from "./ui/theme.js";

/** Window for the second press of ctrl+c or escape. @provenance design */
const PRESS_AGAIN_MS = 1_500;

export function createPrompt(session: Session): PromptBox {
  const { app } = session;
  const prompt = new PromptBox(app.tui, editorTheme, { paddingX: 0, autocompleteMaxVisible: 8 });
  prompt.facts = promptFacts(app, () => isEmptyChat(app), queueActions(app));
  prompt.setAutocompleteProvider(
    createCompletion({
      commands: () => [
        ...commands().flatMap((entry) =>
          namesOf(entry).map((name) => ({ name, description: entry.description }))
        ),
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
  prompt.onChange = (text) => {
    if (!text) app.promptEmptied();
  };
  app.prompt = prompt;
  return prompt;
}

function openPalette(session: Session, prompt: PromptBox): void {
  palette(
    session.app,
    session.runtimeList.map((entry) => ({
      ...paletteEntry(entry),
      run: () => prompt.setText(`/${str(entry.id)} `)
    }))
  );
}

function command(app: App, name: string): void {
  const entry = commands().find((candidate) => candidate.name === name);
  if (entry) runCommand(app, entry);
}

/**
 * Escape means the nearest thing it can end: an edit, then the run. With neither and nothing typed,
 * twice in a row opens rewind.
 */
function escapeKey(app: App, prompt: PromptBox): () => boolean {
  let armed = 0;
  return () => {
    const first = armed;
    armed = 0;
    if (prompt.isShowingAutocomplete()) {
      // A lone slash only opened the list, and would stand before the next one typed.
      if (prompt.getText() !== "/") return false;
      prompt.setText("");
      return true;
    }
    if (app.draft.editing) {
      app.endEdit();
      return true;
    }
    if (app.view().stream.scalars.generating === true) {
      stopRun(app);
      return true;
    }
    if (prompt.getText()) return false;
    if (Date.now() - first < PRESS_AGAIN_MS) {
      command(app, "rewind");
      return true;
    }
    armed = Date.now();
    return false;
  };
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
function act(session: Session, prompt: PromptBox, data: string, escape: () => boolean): boolean {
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
  else if (matchesKey(data, Key.escape)) return escape();
  // What waits is changed where it stands: out of the history it would be sent a second time.
  else if (matchesKey(data, Key.up) && !app.draft.editing && !prompt.getText())
    return editLastQueued(app);
  else return false;
  return true;
}

export function bindKeys(session: Session, prompt: PromptBox, quit: () => void): void {
  const { app } = session;
  let lastInterrupt = 0;
  const escape = escapeKey(app, prompt);
  const interrupt = () => {
    if (app.hasOverlay()) app.dismissTop();
    else if (prompt.getText()) {
      // Cleared, not lost: arrow up brings it back.
      prompt.addToHistory(prompt.getExpandedText());
      prompt.setText("");
    } else if (Date.now() - lastInterrupt < PRESS_AGAIN_MS) quit();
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
    else if (!act(session, prompt, data, escape)) {
      app.lastTyped = Date.now();
      return undefined;
    }
    app.refresh();
    return { consume: true };
  });
}
