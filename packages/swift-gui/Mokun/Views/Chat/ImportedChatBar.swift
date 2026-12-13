// Views/Chat/ImportedChatBar.swift
// An imported chat is read-only: this bar takes the composer's place and continues it as a new
// chat in the same project.

import SwiftUI

struct ImportedChatBar: View {
    let session: SessionSummary

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(ChatProjectStore.self) private var chatProjects

    @State private var isStarting = false

    private var assistantName: String { session.importedFrom?.assistant.displayName ?? "" }

    var body: some View {
        HStack(spacing: 12) {
            MokunSymbolImage(name: "lock", pointSize: MokunIconSize.control, weight: .medium)
                .foregroundStyle(MokunTheme.inkMuted)
            Text("Imported from \(assistantName) · read-only")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
            Spacer(minLength: 8)
            Button(action: continueAsNewChat) {
                ImportBusyLabel(title: String(localized: "Continue as new chat"), isBusy: isStarting)
            }
            .buttonStyle(MokunPrimaryButtonStyle(size: .regular))
            .disabled(isStarting)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .onboardingPanel()
        .accessibilityElement(children: .contain)
    }

    private func continueAsNewChat() {
        isStarting = true
        let project = chatProjects.project(with: session.projectId)
        Task {
            _ = await SessionListViewModel().startSession(apiService: apiService, appState: appState, project: project)
            isStarting = false
        }
    }
}
