/**
 * "Import cookies from your browser" for the browser pane — Swift
 * `BrowserCookieImportSheet` parity. Step one picks the browser profile and
 * "stay signed in", step two the websites to bring over. The runtime owns
 * the sources, reading / decrypting the stores and the shared cookie jar
 * (`browserPaneCookies`); this dialog only walks the user through it and
 * never sees a cookie value. Closing without importing answers the offer
 * (`dismiss`), so the pane does not ask again by itself.
 */

import { SearchField } from "../../ui/primitives/TextField.js";
import { useEffect, useMemo, useRef, useState, type JSX } from "react";
import {
  cookieSourceTitle,
  filterCookieSites,
  type BrowserCookieSiteView,
  type BrowserCookieSourceView
} from "../../domain/browser-cookie-import.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { Switch } from "../../ui/primitives/Switch.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import type { BrowserPanePort } from "./browser-pane-port.js";
import { uiText } from "../../i18n/ui-text.js";

export interface BrowserCookieImportDialogProps {
  mode: ThemeMode;
  port: Pick<BrowserPanePort, "cookies">;
  /** `imported` = sign-ins arrived (the pane reloads its page). */
  onClose: (imported: boolean) => void;
}

type Step = "choose" | "scanning" | "sites" | "importing";

export function BrowserCookieImportDialog({
  mode,
  port,
  onClose
}: BrowserCookieImportDialogProps): JSX.Element {
  const palette = paletteFor(mode);
  const [step, setStep] = useState<Step>("choose");
  const [sources, setSources] = useState<BrowserCookieSourceView[] | null>(null);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [persist, setPersist] = useState(true);
  const [persistAvailable, setPersistAvailable] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [sites, setSites] = useState<BrowserCookieSiteView[]>([]);
  const [unreadable, setUnreadable] = useState(0);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    void port.cookies({ action: "sources" }).then((answer) => {
      if (!alive.current) return;
      setSources(answer.sources);
      setSourceId(answer.sources[0]?.id ?? null);
      if (answer.status) {
        setPersistAvailable(answer.status.persistAvailable);
        setPersist(
          answer.status.persistAvailable && (answer.status.persist || answer.status.cookies === 0)
        );
      }
      if (!answer.ok) setFailure(answer.reason);
      else if (answer.sources.length === 0) setFailure(uiText("browser.cookies.noSources"));
    });
    return () => {
      alive.current = false;
    };
  }, [port]);

  const source = sources?.find((candidate) => candidate.id === sourceId) ?? null;
  const visible = useMemo(() => filterCookieSites(sites, query), [sites, query]);
  const allVisibleChosen = visible.length > 0 && visible.every((site) => chosen.has(site.site));
  const busy = step === "scanning" || step === "importing" || sources === null;

  const dismiss = (): void => {
    void port.cookies({ action: "dismiss" });
    onClose(false);
  };

  const scan = (): void => {
    if (!source) return;
    setFailure(null);
    setStep("scanning");
    void port.cookies({ action: "scan", sourceId: source.id }).then((answer) => {
      if (!alive.current) return;
      if (!answer.ok || !answer.token) {
        setStep("choose");
        setFailure(
          answer.reason ??
            uiText("browser.cookies.unreadableSource", { browser: source.browserName })
        );
        return;
      }
      setToken(answer.token);
      setSites(answer.sites);
      setUnreadable(answer.unreadable);
      setChosen(new Set());
      setStep("sites");
    });
  };

  const importChosen = (): void => {
    if (!token || chosen.size === 0) return;
    setFailure(null);
    setStep("importing");
    void port
      .cookies({
        action: "import",
        token,
        sites: [...chosen].sort(),
        persist: persist && persistAvailable
      })
      .then((answer) => {
        if (!alive.current) return;
        if (!answer.ok) {
          // An expired scan cannot be retried; start over from the browser choice.
          setStep(answer.code === "expired_scan" ? "choose" : "sites");
          setFailure(answer.reason);
          return;
        }
        onClose(true);
      });
  };

  const toggleSite = (site: string): void => {
    setChosen((previous) => {
      const next = new Set(previous);
      if (next.has(site)) next.delete(site);
      else next.add(site);
      return next;
    });
  };

  const setAllVisible = (on: boolean): void => {
    setChosen((previous) => {
      const next = new Set(previous);
      for (const site of visible) {
        if (on) next.add(site.site);
        else next.delete(site.site);
      }
      return next;
    });
  };

  const muted = { ...roleStyle("caption", "inherit"), color: palette.inkMuted } as const;
  const failureLine = failure ? (
    <p role="alert" style={{ ...muted, margin: "10px 0 0", color: palette.danger }}>
      {failure}
    </p>
  ) : null;

  if (step === "sites" || step === "importing") {
    const from = source?.browserName ?? uiText("browser.cookies.yourBrowser");
    return (
      <Dialog
        mode={mode}
        glyph="globe"
        title={uiText("browser.cookies.chooseSites")}
        subtitle={uiText("browser.cookies.sitesFrom", { count: sites.length, browser: from })}
        onClose={dismiss}
        dismissible={step !== "importing"}
        footer={
          <>
            <Button
              mode={mode}
              variant="secondary"
              onClick={dismiss}
              disabled={step === "importing"}
            >
              {uiText("browser.cookies.cancel")}
            </Button>
            <Button
              mode={mode}
              variant="primary"
              onClick={importChosen}
              disabled={chosen.size === 0 || step === "importing"}
            >
              {uiText("browser.cookies.importSites", { count: chosen.size })}
            </Button>
          </>
        }
      >
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
          <SearchField
            mode={mode}
            size="compact"
            aria-label={uiText("browser.cookies.searchSites")}
            placeholder={uiText("browser.cookies.searchSites")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => setQuery("")}
            style={{ flex: 1 }}
          />
          <Button
            mode={mode}
            variant="secondary"
            size="compact"
            disabled={visible.length === 0}
            onClick={() => setAllVisible(!allVisibleChosen)}
          >
            {allVisibleChosen
              ? uiText("browser.cookies.selectNone")
              : uiText("browser.cookies.selectAll")}
          </Button>
        </div>
        {visible.length === 0 ? (
          <p style={muted}>
            {sites.length === 0
              ? uiText("browser.cookies.noCookies")
              : uiText("browser.cookies.noMatch")}
          </p>
        ) : null}
        <ul
          style={{
            listStyle: "none",
            margin: 0,
            padding: 0,
            display: "flex",
            flexDirection: "column",
            gap: 4
          }}
        >
          {visible.map((site) => (
            <li key={site.site}>
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  minHeight: 28,
                  ...sizeStyle("body"),
                  color: palette.ink
                }}
              >
                <input
                  type="checkbox"
                  className="cx-checkbox"
                  checked={chosen.has(site.site)}
                  onChange={() => toggleSite(site.site)}
                />
                <span style={{ flex: 1, minWidth: 0 }}>{site.site}</span>
                <span style={muted}>
                  {uiText("browser.cookies.cookieCount", { count: site.cookies })}
                </span>
              </label>
            </li>
          ))}
        </ul>
        {unreadable > 0 ? (
          <p style={{ ...muted, margin: "10px 0 0" }}>
            {uiText("browser.cookies.unreadable", { count: unreadable })}
          </p>
        ) : null}
        {failureLine}
      </Dialog>
    );
  }

  const options = (sources ?? []).map((candidate) => ({
    value: candidate.id,
    label: cookieSourceTitle(candidate),
    glyph: "globe"
  }));
  return (
    <Dialog
      mode={mode}
      glyph="key"
      title={uiText("browser.cookies.title")}
      subtitle={uiText("browser.cookies.subtitle")}
      onClose={dismiss}
      dismissible={step !== "scanning"}
      width={520}
      footer={
        <>
          <Button mode={mode} variant="secondary" onClick={dismiss} disabled={step === "scanning"}>
            {uiText("browser.cookies.notNow")}
          </Button>
          <Button mode={mode} variant="primary" onClick={scan} disabled={!source || busy}>
            {uiText("browser.cookies.import")}
          </Button>
        </>
      }
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ ...sizeStyle("body", "medium"), color: palette.ink }}>
          {uiText("browser.cookies.from")}
        </span>
        <PopupMenuButton
          mode={mode}
          variant="bezel"
          ariaLabel={uiText("browser.cookies.browser")}
          options={options}
          value={sourceId}
          fallbackLabel={
            sources === null
              ? uiText("browser.cookies.lookingForBrowsers")
              : uiText("browser.cookies.noBrowser")
          }
          disabled={options.length === 0 || busy}
          onSelect={(id) => {
            setSourceId(id);
            setFailure(null);
          }}
          style={{ flex: 1 }}
        />
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          marginTop: 14,
          padding: 14,
          borderRadius: radii.card,
          background: withAlpha(palette.panelMuted, 0.6)
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ ...sizeStyle("body", "medium"), color: palette.ink }}>
            {uiText("browser.cookies.staySignedIn")}
          </div>
          <div style={muted}>
            {persistAvailable
              ? uiText("browser.cookies.staySignedInHint")
              : uiText("browser.cookies.needsKeyring")}
          </div>
        </div>
        <Switch
          mode={mode}
          label={uiText("browser.cookies.staySignedIn")}
          checked={persist && persistAvailable}
          disabled={!persistAvailable || busy}
          onToggle={() => setPersist(!persist)}
        />
      </div>
      <p style={{ ...muted, margin: "14px 0 0" }}>
        {source && source.browser !== "firefox"
          ? uiText("browser.cookies.noteUnlock", { browser: source.browserName })
          : uiText("browser.cookies.note")}
      </p>
      {failureLine}
    </Dialog>
  );
}
