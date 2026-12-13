// Agents/AgentStartingDock.swift
// The two places an `@` start shows in a chat: "Starting…" above the composer
// while the call runs, and the saved "Started <agent> · Open" row in the
// transcript (the runtime's display-only `agent_started` notice).

import SwiftUI

struct AgentStartingDock: View {
    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService

    private var starting: AgentStarting? {
        appState.startingAgents[apiService.displayedSessionId ?? ""]
    }

    var body: some View {
        if let starting {
            HStack(spacing: 8) {
                MokunSpinner()
                Text("Starting \(starting.title)…")
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(1)
                Spacer(minLength: 0)
            }
            .frame(maxWidth: MokunTheme.composerMaxWidth)
            .windowAxisCentered()
            .padding(.horizontal, 24)
            .padding(.top, 8)
            .accessibilityElement(children: .combine)
        }
    }
}

/// "Started agent “Morning briefing”" with a way into the run chat.
struct AgentStartedNoticeRow: View {
    let notice: AgentStartedNotice
    var isFirst = false
    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        HStack(spacing: 8) {
            MokunSymbolImage(name: "bolt", pointSize: MokunIconSize.inline, weight: .semibold)
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
            Text(notice.text)
                .font(MokunType.chatChrome(fontSize, offset: -3, min: MokunType.caption, max: MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(2)
            Button("Open") {
                SessionListViewModel.focusSession(id: notice.sessionId, apiService: apiService, appState: appState)
            }
            .buttonStyle(.plain)
            .font(MokunType.chatChrome(fontSize, offset: -3, min: MokunType.caption, max: MokunType.bodySmall, weight: .semibold))
            .foregroundStyle(MokunTheme.accent)
            .help(String(localized: "Open the run chat"))
        }
        .frame(maxWidth: .infinity, alignment: .center)
        .padding(.horizontal, 20)
        .padding(.vertical, isFirst ? 14 : 6)
        .accessibilityElement(children: .contain)
    }
}
