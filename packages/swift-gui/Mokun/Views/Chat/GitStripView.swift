import AppKit
import SwiftUI

/// Code-mode repository strip directly above the composer: repo + branch on
/// the left; uncommitted line counts, the branch's PR with its CI state, a
/// commit/PR split button and a close button on the right. Renders the
/// runtime's `gitStrip` scalar only; actions go through `runGitStripAction`.
struct ComposerGitStrip: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(GitStripStore.self) private var store
    @State private var merge = SessionWorktreeMergeModel()

    private var sessionId: String? { apiService.displayedSessionId }
    private var isRunning: Bool { apiService.chromeState?.generating == true }

    private var offeredMerge: GitStripMerge? {
        guard apiService.scope?.workingCopyRoot != nil, let info = merge.info else { return nil }
        return GitStripMerge(base: info.base, hasWork: info.hasWork, isRunning: isRunning)
    }

    var body: some View {
        if appState.surfaceMode.capabilities.showsCodeTools,
           let strip = apiService.workspace.gitStrip {
            VStack(spacing: 6) {
                if let commit = store.commit {
                    GitCommitCard(model: commit, branch: strip.branch, onClose: closeCommit) { subject in
                        closeCommit()
                        appState.showToast(String(localized: "Committed: \(subject)"), isError: false)
                    }
                    .transition(.opacity.combined(with: .offset(y: 6)))
                }
                GitStripBar(
                    strip: strip,
                    merge: offeredMerge,
                    runningAction: store.runningAction,
                    isSettingCare: store.isSettingCare,
                    onCommand: perform,
                    onCare: { options in store.setCare(options) { await apiService.setPullRequestCare($0) } }
                )
            }
            .padding(.bottom, 6)
            .task(id: mergeReading(strip)) {
                guard let sessionId, apiService.scope?.workingCopyRoot != nil else { return }
                await merge.load(sessionId: sessionId, git: apiService)
            }
            .modifier(SessionWorktreeMergeDialog(model: merge, sessionId: sessionId))
            // The card holds the files and the draft of the chat it was opened in.
            .onChange(of: [apiService.scope?.workspaceRoot, apiService.displayedSessionId]) { store.closeCommit() }
        }
    }

    /// What a merge would bring changes with the strip; a run changes it with every step, and a merge waits for its end.
    private func mergeReading(_ strip: GitStripSnapshot) -> MergeReading {
        MergeReading(
            sessionId: sessionId, worktree: apiService.scope?.workingCopyRoot,
            isRunning: isRunning, strip: isRunning ? nil : strip
        )
    }

    private struct MergeReading: Equatable {
        let sessionId: String?
        let worktree: String?
        let isRunning: Bool
        let strip: GitStripSnapshot?
    }

    private func closeCommit() {
        withAnimation(MokunMotion.standard) { store.closeCommit() }
    }

    private func perform(_ command: GitStripCommand) {
        switch command {
        case .viewPullRequest(let url):
            ChatLinkOpenPolicy.open(url)
        case .mergeWorktree:
            Task { await merge.begin(git: apiService) }
        case .run(.commit):
            withAnimation(MokunMotion.standard) { store.openCommit(git: apiService) }
        case .run(let action):
            store.run(action) { action in await apiService.runGitStripAction(action) }
        }
    }
}

struct GitStripBar: View {
    let strip: GitStripSnapshot
    var merge: GitStripMerge?
    var runningAction: GitStripAction? = nil
    var isSettingCare = false
    let onCommand: (GitStripCommand) -> Void
    var onCare: (PullRequestCareOptions?) -> Void = { _ in }

    private let controlHeight: CGFloat = 26

    var body: some View {
        let bar = RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous)
        HStack(spacing: 8) {
            repoLabel
                .layoutPriority(1)
            Spacer(minLength: 8)
            if let pr = strip.pullRequest {
                pullRequestChip(pr)
            }
            if GitStripPolicy.offersCare(strip), let number = strip.care?.number ?? strip.pullRequest?.number {
                PullRequestCareButton(
                    number: number, care: strip.care, isBusy: isSettingCare, height: controlHeight, onChange: onCare
                )
                .fixedSize()
            }
            splitButton
                .fixedSize()
        }
        .padding(.leading, 12)
        .padding(.trailing, 6)
        .padding(.vertical, 6)
        .background(bar.fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed)))
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Repository \(strip.repoName)")
    }

    private var repoLabel: some View {
        HStack(spacing: 8) {
            Text(strip.repoName)
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
            Text(strip.branch ?? strip.unfinished?.branch
                ?? String(localized: "detached", comment: "Git: HEAD is not on a branch"))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
                .truncationMode(.middle)
                .help(strip.branch.map { String(localized: "Branch \($0)") } ?? String(localized: "HEAD is detached"))
            if let unfinished = strip.unfinished, let label = GitStripPolicy.unfinishedLabel(unfinished) {
                Text(label)
                    .foregroundStyle(MokunTheme.warning)
                    .lineLimit(1)
                    .layoutPriority(1)
            }
        }
        .font(MokunType.mono(MokunType.monoCaption, weight: .medium))
    }

    private func pullRequestChip(_ pr: GitPullRequestStatus) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
        let glyph = GitStripCheckGlyph(pr)
        return Button {
            if let url = URL(string: pr.url) { onCommand(.viewPullRequest(url)) }
        } label: {
            HStack(spacing: 6) {
                Text("#\(pr.number)")
                    .font(MokunType.mono(MokunType.monoCaption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkSecondary)
                checkGlyph(glyph)
            }
            .padding(.horizontal, 8)
            .frame(height: controlHeight)
            .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .focusable(false)
        .help(pullRequestHelp(pr, glyph: glyph))
        .accessibilityLabel(Text(verbatim: "#\(pr.number) \(pr.title)"))
        .accessibilityValue(checksSummary(pr, glyph: glyph))
    }

    @ViewBuilder
    private func checkGlyph(_ glyph: GitStripCheckGlyph) -> some View {
        switch glyph {
        case .none:
            EmptyView()
        case .pending:
            MokunSymbolImage(name: "clock", pointSize: MokunIconSize.tiny, weight: .semibold)
                .foregroundStyle(MokunTheme.inkMuted)
        case .passing:
            MokunSymbolImage(name: "checkmark", pointSize: MokunIconSize.tiny, weight: .bold)
                .foregroundStyle(MokunTheme.success)
        case .failing:
            MokunSymbolImage(name: "xmark", pointSize: MokunIconSize.tiny, weight: .bold)
                .foregroundStyle(MokunTheme.danger)
        case .conflicted:
            MokunSymbolImage(name: "exclamationmark.triangle", pointSize: MokunIconSize.tiny, weight: .bold)
                .foregroundStyle(MokunTheme.warning)
        }
    }

    private func checksSummary(_ pr: GitPullRequestStatus, glyph: GitStripCheckGlyph) -> String {
        switch glyph {
        case .none: return String(localized: "No checks")
        case .pending: return String(localized: "Checks running: \(pr.checks.passed) of \(pr.checks.total) passed")
        case .passing: return String(localized: "Checks passed")
        case .conflicted: return String(localized: "Conflicts with its base branch")
        case .failing:
            let names = pr.checks.failing.map(\.name).prefix(3).joined(separator: ", ")
            return names.isEmpty ? String(localized: "Checks failing") : String(localized: "Failing: \(names)")
        }
    }

    private func pullRequestHelp(_ pr: GitPullRequestStatus, glyph: GitStripCheckGlyph) -> String {
        let elsewhere = strip.careElsewhere == true ? [String(localized: "Another chat looks after it")] : []
        return ([pr.title, checksSummary(pr, glyph: glyph)] + elsewhere + [String(localized: "Open in browser")])
            .joined(separator: "\n")
    }

    private var splitButton: some View {
        let primary = GitStripPolicy.primary(for: strip, merge: merge)
        let shape = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
        return HStack(spacing: 0) {
            Button {
                onCommand(primary.command)
            } label: {
                HStack(spacing: 6) {
                    if case .run(let action) = primary.command, runningAction == action {
                        MokunSpinner(size: .mini)
                    }
                    Text(primary.command.title)
                        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                        .foregroundStyle(primary.isEnabled ? MokunTheme.ink : MokunTheme.inkMuted)
                        .lineLimit(1)
                }
                .padding(.horizontal, 10)
                .frame(height: controlHeight)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .focusable(false)
            .disabled(!primary.isEnabled || runningAction != nil)
            .help(primary.disabledReason ?? "")

            Rectangle()
                .fill(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid))
                .frame(width: 1, height: controlHeight - 10)

            MokunToolbarMenu(systemImage: "chevron.down", help: "More git actions") {
                ForEach(GitStripPolicy.menuItems(for: strip, merge: merge)) { item in
                    Button(item.command.title) { onCommand(item.command) }
                        .disabled(!item.isEnabled || runningAction != nil)
                        .help(item.disabledReason ?? "")
                }
            }
            .frame(height: controlHeight)
        }
        .background(shape.fill(MokunTheme.chromeRaised.opacity(MokunOpacity.nearSolid)))
        .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        .clipShape(shape)
    }
}
