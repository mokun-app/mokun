import SwiftUI

/// The dialog behind "Merge into main…": what goes over, the message for what is not committed yet, and,
/// when both sides changed a file, the offer to combine them in the chat.
struct SessionWorktreeMergeDialog: ViewModifier {
    @Bindable var model: SessionWorktreeMergeModel
    let sessionId: String?

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    func body(content: Content) -> some View {
        content.mokunAlert(.verbatim(title), isPresented: $model.isPresented, presenting: model.info) { info in
            actions(info)
        } message: { info in
            message(info)
        }
    }

    private var title: String {
        switch model.stage {
        case .conflict(let files):
            if let only = files.first, files.count == 1 {
                String(localized: "\((only as NSString).lastPathComponent) was changed on both sides")
            } else {
                String(localized: "\(files.count) files were changed on both sides")
            }
        case .blocked: String(localized: "Nothing was merged")
        case .ask, nil: String(localized: "Merge \(model.info?.branch ?? "") into \(model.info?.base ?? "")?")
        }
    }

    @ViewBuilder
    private func message(_ info: SessionWorktreeInfo) -> some View {
        switch model.stage {
        case .conflict(let files):
            VStack(alignment: .leading, spacing: 10) {
                if files.count > 1 {
                    Text(verbatim: files.joined(separator: "\n"))
                        .font(MokunType.mono(MokunType.monoCaption))
                        .lineLimit(8)
                }
                Text("Nothing was merged, and your project folder is unchanged. Mokun can combine both versions in the worktree first. You then see the result before it goes into \(info.base).")
            }
        case .blocked(let reason):
            Text(verbatim: reason)
        case .ask, nil:
            VStack(alignment: .leading, spacing: 14) {
                Text("\(info.files) files go into your project folder. After that the worktree and its branch are removed, and this chat continues in the project folder.")
                if model.needsMessage {
                    Text("\(info.uncommitted.count) files are not committed yet. Commit them as")
                        .foregroundStyle(MokunTheme.ink)
                }
            }
        }
    }

    @ViewBuilder
    private func actions(_ info: SessionWorktreeInfo) -> some View {
        switch model.stage {
        case .conflict(let files):
            Button("Not now", role: .cancel) {}
            Button("Combine in the chat") { combine(info, files: files) }
        case .blocked:
            Button("Close", role: .cancel) {}
        case .ask, nil:
            if model.needsMessage {
                TextField(
                    model.isWriting ? String(localized: "Mokun is writing the message…") : String(localized: "What this commit changes"),
                    text: $model.message
                )
                .accessibilityLabel("Message")
            }
            Button("Cancel", role: .cancel) {}
            Button(model.needsMessage ? LocalizedStringKey("Commit and merge") : LocalizedStringKey("Merge")) { merge() }
                .disabled(!model.canMerge)
        }
    }

    private func merge() {
        Task {
            guard let report = await model.merge(git: apiService) else { return }
            appState.showToast(report.message, isError: report.isError)
            apiService.invalidateSessionsCache()
        }
    }

    private func combine(_ info: SessionWorktreeInfo, files: [String]) {
        guard let sessionId else { return }
        let request = SessionWorktreeMergeModel.combineRequest(info, files: files)
        Task {
            do {
                let sent = try await apiService.sendMessage(request, sessionId: sessionId)
                if !sent.success {
                    appState.showToast(sent.reason ?? String(localized: "Could not send the message"), isError: true)
                }
            } catch {
                appState.showToast(String(localized: "Failed to send — \(error.localizedDescription)"), isError: true)
            }
        }
    }
}
