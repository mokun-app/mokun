// Views/SessionWorktreeDiscardDialogs.swift
// The sidebar row's "Discard worktree" confirms: the first names what goes
// and what stays, the second (only when the runtime would lose work) names
// how much. The runtime removes the folder; this asks and reports.

import SwiftUI

struct SessionWorktreeDiscardDialogs: ViewModifier {
    @Bindable var model: SessionWorktreeDiscardModel
    /// The runtime removed the worktree: reload the catalog (row loses its branch chip).
    let onDiscarded: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    func body(content: Content) -> some View {
        content.mokunAlert(
            .verbatim(title), action: .sessionWorktreeDiscard,
            isPresented: $model.promptIsPresented
        ) {
            actions
        } message: {
            message
        }
    }

    private var title: String {
        switch model.prompt {
        case .force(.uncommittedFiles): String(localized: "Discard uncommitted changes?")
        case .force(.unmergedCommits): String(localized: "Delete the unmerged branch?")
        case .confirm, nil: String(localized: "Discard this chat's worktree?")
        }
    }

    @ViewBuilder
    private var message: some View {
        switch model.prompt {
        case .force(.uncommittedFiles(let count)):
            Text(String(localized: "\(count) uncommitted files in this worktree will be lost."))
        case .force(.unmergedCommits(let count)):
            Text(String(localized: "\(count) commits on this branch are not in the project folder's branch. Deleting the branch loses them."))
        case .confirm, nil:
            Text("Its folder is removed and its dev servers stop. The chat stays and continues in the project folder, so further edits land there. If work would be lost, Mokun asks once more.")
        }
    }

    @ViewBuilder
    private var actions: some View {
        switch model.prompt {
        case .force(.uncommittedFiles):
            Button("Cancel", role: .cancel) {}
            Button("Discard anyway", role: .destructive) { run() }
        case .force(.unmergedCommits):
            Button("Cancel", role: .cancel) {}
            Button("Delete branch anyway", role: .destructive) { run() }
        case .confirm, nil:
            if let branch = model.candidate?.gitBranch?.nilIfEmpty {
                Toggle(isOn: $model.deleteBranch) {
                    Text("Also delete the branch \(branch)")
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(MokunTheme.ink)
                }
                .toggleStyle(.mokunRow)
            }
            Button("Cancel", role: .cancel) {}
            Button("Discard worktree", role: .destructive) { run() }
        }
    }

    private func run() {
        Task {
            let report = await model.submit { sessionId, deleteBranch, force in
                try await apiService.discardSessionWorktree(
                    sessionId: sessionId,
                    deleteBranch: deleteBranch,
                    forceDirty: force.dirty,
                    forceUnmerged: force.unmerged
                )
            }
            guard let report else { return }
            appState.showToast(report.message, isError: report.isError)
            if report.discarded { onDiscarded() }
        }
    }
}
