/**
 * Project group › Index maintenance: how big the index is, and "Rebuild index" /
 * "Delete index" behind a confirmation. The runtime does the work
 * (`clearProjectKnowledgeIndex`); deleting leaves indexing paused, which the
 * activity line above offers to resume.
 */

import { useRef, useState, useEffect, type JSX } from "react";

import {
  knowledgeIndexActionLabel,
  knowledgeIndexConfirmation,
  type KnowledgeIndexClearKind
} from "../../domain/knowledge-index-presentation.js";
import { uiText } from "../../i18n/ui-text.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";

export function KnowledgeIndexManagement({
  mode,
  summary,
  onClear,
  onDone
}: {
  mode: ThemeMode;
  summary: string[];
  /** True when the runtime did it. */
  onClear: (rebuild: boolean) => Promise<boolean>;
  /** After each action, done or failed: reload the status. */
  onDone: () => Promise<void>;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [asking, setAsking] = useState<KnowledgeIndexClearKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const run = async (kind: KnowledgeIndexClearKind): Promise<void> => {
    setAsking(null);
    setBusy(true);
    const done = await onClear(kind === "rebuild").catch(() => false);
    await onDone();
    if (!mountedRef.current) return;
    setFailed(!done);
    setBusy(false);
  };

  const confirmation = asking ? knowledgeIndexConfirmation(asking) : null;
  return (
    <div
      data-testid="knowledge-index-management"
      style={{ display: "flex", flexDirection: "column", gap: 8, flexShrink: 0 }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            flex: 1,
            minWidth: 0,
            ...sizeStyle("body"),
            color: palette.inkSecondary
          }}
        >
          {summary.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </div>
        <Button
          mode={mode}
          variant="secondary"
          size="compact"
          disabled={busy}
          onClick={() => setAsking("rebuild")}
        >
          {knowledgeIndexActionLabel("rebuild")}
        </Button>
        <Button
          mode={mode}
          variant="danger"
          size="compact"
          disabled={busy}
          onClick={() => setAsking("clear")}
        >
          {knowledgeIndexActionLabel("clear")}
        </Button>
      </div>
      {failed ? (
        <span role="status" style={{ ...sizeStyle("bodySmall"), color: palette.warning }}>
          {knowledgeIndexActionLabel("failed")}
        </span>
      ) : null}
      {asking && confirmation ? (
        <AlertDialog
          mode={mode}
          title={confirmation.title}
          message={confirmation.message}
          onDismiss={() => setAsking(null)}
          actions={[
            {
              label: uiText("chat.common.cancel"),
              role: "cancel",
              onSelect: () => setAsking(null)
            },
            {
              label: confirmation.confirmLabel,
              ...(confirmation.destructive
                ? { role: "destructive" as const, actionId: "knowledge.index.delete" as const }
                : { role: "default" as const }),
              onSelect: () => void run(asking)
            }
          ]}
        />
      ) : null}
    </div>
  );
}
