/**
 * Inline MCP App view under a completed tool step (Swift `McpAppInlineCard`).
 *
 * Frames the runtime-built host page from the native `mokun-mcp-app:` scheme
 * in an opaque `sandbox="allow-scripts"` iframe and relays its messages. The
 * text result stays in the rail regardless; Retry reloads the page (a fresh
 * `getMcpAppView`) and never re-runs the tool.
 */
import { useEffect, useRef, useState, type JSX } from "react";
import type { McpAppBindingView } from "../../domain/presentation.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import {
  clampMcpAppHeight,
  MCP_APP_INITIAL_HEIGHT,
  MCP_APP_PAGE_REPLY,
  readMcpAppPageMessage,
  type McpAppHostActions
} from "./mcp-app-host.js";
import { useMcpAppLinkGate } from "./use-mcp-app-link-gate.js";
import { uiText } from "../../i18n/ui-text.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";

export function McpAppCard({
  mode,
  toolCallId,
  binding,
  actions
}: {
  mode: ThemeMode;
  toolCallId: string;
  binding: McpAppBindingView;
  actions: McpAppHostActions;
}): JSX.Element {
  const palette = paletteFor(mode);
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [prefersBorder, setPrefersBorder] = useState(true);
  const [failure, setFailure] = useState<string | null>(null);
  const [height, setHeight] = useState(MCP_APP_INITIAL_HEIGHT);
  const [reloadToken, setReloadToken] = useState(0);
  const linkGate = useMcpAppLinkGate((l) => actionsRef.current.openExternal(l), !!url && !failure);
  const requestOpenLinkRef = useRef(linkGate.request);
  requestOpenLinkRef.current = linkGate.request;

  useEffect(() => {
    let cancelled = false;
    let staged: string | null = null;
    const host = actionsRef.current;
    void (async () => {
      const view = await host.getView(toolCallId, mode === "dark" ? "dark" : "light");
      if (cancelled) return;
      if (!view.ok) {
        setFailure(view.error);
        return;
      }
      try {
        staged = await host.stageView(view.html);
      } catch (error) {
        if (!cancelled) setFailure(unknownErrorMessage(error, uiText("chat.mcpApp.stageFailed")));
        return;
      }
      if (cancelled) {
        host.releaseView(staged);
        return;
      }
      setPrefersBorder(view.prefersBorder);
      setUrl(staged);
    })();
    return () => {
      cancelled = true;
      if (staged) host.releaseView(staged);
    };
  }, [toolCallId, mode, reloadToken]);

  useEffect(() => {
    if (!url) return;
    const onMessage = (event: MessageEvent): void => {
      const frame = frameRef.current;
      if (!frame?.contentWindow || event.source !== frame.contentWindow) return;
      const message = readMcpAppPageMessage(event.data);
      if (!message) return;
      switch (message.kind) {
        case "size":
          setHeight(clampMcpAppHeight(message.height));
          return;
        case "openLink":
          requestOpenLinkRef.current(message.url);
          return;
        case "error":
          setFailure(message.message);
          return;
        case "callTool": {
          const target = frame.contentWindow;
          void actionsRef.current
            .callTool(toolCallId, message.name, message.arguments)
            .then((reply) => {
              target.postMessage(
                { type: MCP_APP_PAGE_REPLY, callId: message.callId, ...reply },
                "*"
              );
            });
          return;
        }
        case "ready":
          return;
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [url, toolCallId]);

  const caption = {
    fontFamily: fontStacks.chrome,
    ...sizeStyle("caption"),
    color: palette.inkMuted
  };

  if (failure) {
    return (
      <McpAppFailure
        mode={mode}
        failure={failure}
        onRetry={() => {
          setFailure(null);
          setUrl(null);
          setHeight(MCP_APP_INITIAL_HEIGHT);
          setReloadToken((token) => token + 1);
        }}
      />
    );
  }
  if (!url) {
    return <div style={caption}>{uiText("chat.mcpApp.loading", { tool: binding.toolName })}</div>;
  }
  return (
    <>
      {linkGate.pendingLink ? (
        <AlertDialog
          mode={mode}
          title={uiText("chat.mcpApp.openLinkTitle")}
          message={linkGate.pendingLink}
          onDismiss={linkGate.cancel}
          actions={[
            { label: uiText("chat.common.cancel"), role: "cancel", onSelect: linkGate.cancel },
            { label: uiText("chat.common.open"), role: "default", onSelect: linkGate.confirm }
          ]}
        />
      ) : null}
      <iframe
        ref={frameRef}
        src={url}
        title={uiText("chat.mcpApp.frame", { tool: binding.toolName })}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        data-mcp-app-view="true"
        style={{
          display: "block",
          width: "100%",
          height,
          border: prefersBorder ? `1px solid ${withAlpha(palette.borderSoft, 0.85)}` : 0,
          borderRadius: radii.row,
          background: "transparent"
        }}
      />
    </>
  );
}

function McpAppFailure({
  mode,
  failure,
  onRetry
}: {
  mode: ThemeMode;
  failure: string;
  onRetry: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="status"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        fontFamily: fontStacks.chrome,
        ...sizeStyle("caption"),
        color: palette.inkMuted
      }}
    >
      <span>{uiText("chat.mcpApp.unavailable", { reason: failure })}</span>
      <Button mode={mode} size="compact" variant="secondary" onClick={onRetry}>
        {uiText("chat.common.retry")}
      </Button>
    </div>
  );
}
