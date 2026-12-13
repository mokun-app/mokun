import SwiftUI

/// The page area when the last navigation failed: the reason and Try again.
struct BrowserLoadErrorView: View {
    let error: BrowserPaneLoadError
    var restart: BrowserTaskRestartStore? = nil
    let onRestart: () -> Void
    let onRetry: () -> Void

    var body: some View {
        VStack(spacing: 12) {
            MokunEmptyState(
                systemImage: "exclamationmark.triangle",
                title: "This page could not be opened",
                text: .verbatim(error.message)
            )
            Text(error.url)
                .font(MokunType.mono(MokunType.monoCaption))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(2)
                .textSelection(.enabled)
            if let task = error.task {
                BrowserServerTaskPanel(
                    task: task,
                    isRestarting: restart?.restarting.contains(task.taskId) == true,
                    error: restart?.error,
                    onRestart: onRestart
                )
            }
            Button("Try again", action: onRetry)
                .buttonStyle(MokunPrimaryButtonStyle())
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(MokunTheme.windowBackground)
    }
}

/// The page area when the tab's renderer crashed.
struct BrowserCrashedView: View {
    let onReload: () -> Void

    var body: some View {
        VStack(spacing: 12) {
            MokunEmptyState(
                systemImage: "exclamationmark.octagon",
                title: "This tab crashed",
                text: "Reload to open the page again."
            )
            Button(MokunAction.pageReload.label, action: onReload)
                .buttonStyle(MokunPrimaryButtonStyle())
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(MokunTheme.windowBackground)
    }
}
