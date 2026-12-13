/**
 * The sign-in card for an HTTP Basic challenge (`prompt.kind: "auth"`): the
 * site and the server's realm, a username and a password. The password lives
 * only in this component's state and is cleared the moment it is answered;
 * it is never logged, stored or put in an attribute other than the field.
 */

import { TextField } from "../../ui/primitives/TextField.js";
import { useState, type JSX } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface BrowserAuthPromptProps {
  mode: ThemeMode;
  site: string;
  realm: string;
  onSubmit: (credentials: { username: string; password: string }) => void;
  onCancel: () => void;
}

export function BrowserAuthPrompt({
  mode,
  site,
  realm,
  onSubmit,
  onCancel
}: BrowserAuthPromptProps): JSX.Element {
  const palette = paletteFor(mode);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const submit = (): void => {
    const credentials = { username, password };
    setPassword("");
    setUsername("");
    onSubmit(credentials);
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      style={{ display: "flex", flexDirection: "column", gap: 10 }}
    >
      <div style={{ ...sizeStyle("body"), color: palette.ink }}>
        {uiText("browser.auth.body", { site })}
      </div>
      {realm ? (
        <div style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
          {uiText("browser.auth.realm", { realm })}
        </div>
      ) : null}
      <TextField
        mode={mode}
        fluid
        autoComplete="off"
        spellCheck={false}
        aria-label={uiText("browser.auth.username")}
        placeholder={uiText("browser.auth.username")}
        value={username}
        onChange={(event) => setUsername(event.target.value)}
      />
      <TextField
        mode={mode}
        fluid
        type="password"
        autoComplete="off"
        aria-label={uiText("browser.auth.password")}
        placeholder={uiText("browser.auth.password")}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      <div style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
        {uiText("browser.auth.note")}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button mode={mode} variant="secondary" type="button" onClick={onCancel}>
          {uiText("browser.prompt.cancel")}
        </Button>
        <Button mode={mode} variant="primary" type="submit" data-default="">
          {uiText("browser.auth.signIn")}
        </Button>
      </div>
    </form>
  );
}
