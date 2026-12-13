/**
 * Copyright (c) Microsoft Corporation.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * Modified for Mokun: see NOTICE.
 */
import React, { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { t } from "../i18n";
import { parseConnectRequest } from "./connectRequest";
import { getOrCreateAuthToken, isValidTokenProof, markPaired, unmarkPaired } from "./pairing";
import { Button, ListItem, PageHeader, TabItem } from "./tabItem";
import * as icons from "./icons";
import "./theme";

import type { MessageKey } from "../i18n";
import type { CandidateGroup, Candidates, PageMessage, Selection, SessionOptions } from "../types";
import type { ConnectRequest, RequestProblem } from "./connectRequest";

type Status =
  | { type: "connecting" | "connected" | "error"; message: string }
  | { type: "error"; message: string };

const ERROR_KEYS: Record<string, MessageKey> = {
  relayUnreachable: "errorRelayUnreachable",
  groupTaken: "errorGroupTaken",
  tabTaken: "errorTabTaken",
  requestClosed: "errorRequestClosed",
  unsupportedColor: "errorUnsupportedColor"
};

function problemMessage(problem: RequestProblem): string {
  switch (problem.kind) {
    case "relayMissing":
      return t("errorRelayMissing");
    case "relayInvalid":
      return t("errorRelayInvalid", problem.url);
    case "relayNotLoopback":
      return t("errorRelayNotLoopback", problem.host);
    case "protocolTooNew":
      return t("errorProtocolTooNew", chrome.runtime.getManifest().version);
    case "protocolTooOld":
      return t("errorProtocolTooOld");
  }
}

function sessionOptions(request: ConnectRequest, pair: boolean): SessionOptions {
  return {
    clientName: request.clientName,
    ...(request.tabGroup ? { tabGroup: request.tabGroup } : {}),
    background: request.background,
    ...(pair ? { pairToken: getOrCreateAuthToken() } : {})
  };
}

const parsed = parseConnectRequest(window.location.search);

const ConnectApp: React.FC = () => {
  const [status, setStatus] = useState<Status | null>(null);
  const [candidates, setCandidates] = useState<Candidates | null>(null);
  const [selection, setSelection] = useState<Selection>({});
  const [pair, setPair] = useState(false);
  const request = "request" in parsed ? parsed.request : undefined;
  const clientName = request?.clientName ?? "";

  const connect = useCallback(
    async (selection: Selection, pair: boolean) => {
      if (!request) return;
      setCandidates(null);
      const message: PageMessage = {
        type: "connect",
        options: sessionOptions(request, pair),
        selection
      };
      // The connect page can become the blank tab of the client, which ends this script before a reply.
      if (pair) markPaired();
      const response = await chrome.runtime
        .sendMessage<PageMessage>(message)
        .catch((e) => ({ error: String(e) }));
      if (response?.success) {
        setStatus({ type: "connected", message: t("connected", request.clientName) });
        return;
      }
      if (pair) unmarkPaired();
      const key = ERROR_KEYS[response?.errorKey];
      setStatus({
        type: "error",
        message: key ? t(key) : response?.error || t("connectFailed", request.clientName)
      });
    },
    [request]
  );

  useEffect(() => {
    document.title = t("connectPageTitle");
    if (!request) {
      if ("problem" in parsed) {
        console.warn("Connect request refused:", parsed.problem);
        setStatus({ type: "error", message: problemMessage(parsed.problem) });
      }
      return;
    }
    const start = async () => {
      setStatus({ type: "connecting", message: t("connectWants", request.clientName) });
      await chrome.runtime.sendMessage<PageMessage>({
        type: "connectionRequested",
        mcpRelayUrl: request.relayUrl
      });
      if (request.tokenProof) {
        // With a token, this page becomes the blank tab of the client; keep the proof out of its history.
        const url = new URL(window.location.href);
        url.searchParams.delete("tokenProof");
        window.history.replaceState(null, "", url);
        // A proof that does not match is a revoked pairing or another relay: the page asks.
        if (await isValidTokenProof(request.tokenProof, request.relayUrl)) {
          await connect({}, false);
          return;
        }
      }
      setCandidates(await chrome.runtime.sendMessage<PageMessage>({ type: "getCandidates" }));
    };
    void start();
    // The service worker holds the pending request and stops after 30s without messages.
    const keepalive = setInterval(
      () => void chrome.runtime.sendMessage<PageMessage>({ type: "keepalive" }).catch(() => {}),
      20_000
    );
    return () => clearInterval(keepalive);
  }, [connect, request]);

  const toggleGroup = (groupId: number) =>
    setSelection(selection.groupId === groupId ? {} : { groupId });
  const toggleTab = (tabId: number) => {
    const tabIds = selection.tabIds ?? [];
    setSelection({
      tabIds: tabIds.includes(tabId) ? tabIds.filter((id) => id !== tabId) : [...tabIds, tabId]
    });
  };

  return (
    <div className="page">
      <PageHeader>
        <a className="page-header-link" href="manage.html" target="_blank" rel="noreferrer">
          {t("manageLink")}
        </a>
      </PageHeader>
      <div className="card">
        {status && <StatusBanner status={status} />}

        {status?.type === "connecting" && (
          <div className="card-body">
            <div className="warning-banner">
              {icons.alert()}
              <div>{t("connectWarning")}</div>
            </div>

            {candidates && (
              <>
                {candidates.groups.length > 0 && (
                  <div>
                    <h2 className="list-title">{t("groupsTitle")}</h2>
                    <div className="list">
                      {candidates.groups.map((group) => (
                        <GroupItem
                          key={group.id}
                          group={group}
                          checked={selection.groupId === group.id}
                          onClick={() => toggleGroup(group.id)}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {candidates.tabs.length > 0 && (
                  <div>
                    <h2 className="list-title">{t("tabsTitle")}</h2>
                    <div className="list">
                      {candidates.tabs.map((tab) => (
                        <TabItem
                          key={tab.id}
                          tab={tab}
                          checked={!!selection.tabIds?.includes(tab.id!)}
                          onClick={() => toggleTab(tab.id!)}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {candidates && (
          <div className="card-footer">
            <label className="check-row">
              <input type="checkbox" checked={pair} onChange={(e) => setPair(e.target.checked)} />
              {t("pairLabel")}
            </label>
            <div className="card-footer-row">
              <div className="muted">{selectionSummary(selection, clientName)}</div>
              <Button variant="primary" onClick={() => connect(selection, pair)}>
                {t("allow")}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

function selectionSummary(selection: Selection, clientName: string): string {
  if (selection.groupId !== undefined) return t("selectedGroup");
  const count = selection.tabIds?.length ?? 0;
  if (count) return count === 1 ? t("selectedTabOne") : t("selectedTabsOther", String(count));
  return t("selectedNothing", clientName);
}

// The colors that Chrome uses for tab groups.
const GROUP_COLORS: Record<string, string> = {
  grey: "#5f6368",
  blue: "#1a73e8",
  red: "#d93025",
  yellow: "#f9ab00",
  green: "#188038",
  pink: "#d01884",
  purple: "#a142f4",
  cyan: "#007b83",
  orange: "#fa903e"
};

const GroupItem: React.FC<{ group: CandidateGroup; checked: boolean; onClick: () => void }> = ({
  group,
  checked,
  onClick
}) => {
  const count = group.tabs.length;
  return (
    <ListItem
      icon={
        <span
          className="tab-favicon group-dot"
          style={{ backgroundColor: GROUP_COLORS[group.color] ?? "" }}
        />
      }
      title={group.title || t("groupUnnamed")}
      subtitle={count === 1 ? t("tabCountOne") : t("tabCountOther", String(count))}
      checked={checked}
      onClick={onClick}
    />
  );
};

const StatusBanner: React.FC<{ status: Status }> = ({ status }) => {
  return (
    <div className={`status-banner ${status.type}`}>
      {status.type === "connected" && icons.check()}
      {status.type === "error" && icons.cross()}
      <div>{status.message}</div>
    </div>
  );
};

const container = document.getElementById("root");
if (container) createRoot(container).render(<ConnectApp />);
