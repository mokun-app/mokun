import MokunGUIKit
import SwiftUI

/// Files Changed strip for Companion. Review stays on the computer; tapping a file opens its preview through
/// the chat's link route, and undoing one file is offered when the turn has a checkpoint (`onRevert` asks for
/// confirmation before anything is put back).
struct TurnFilesChangedReadOnlyCard: View {
    let summary: TurnFilesChangedSummary
    var proseSize: CGFloat = 15
    var onRevert: ((TurnFilesChangedFile) -> Void)?
    @Environment(\.openURL) private var openURL

    private var chromeSize: CGFloat { max(11, proseSize - 4) }

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s0) {
            HStack(spacing: CompanionSpace.s8) {
                Text(headerTitle)
                    .companionFont(CompanionTheme.chrome(chromeSize, weight: .medium))
                    .foregroundStyle(CompanionTheme.inkMuted)
                Spacer(minLength: 8)
                DiffStatBadges(
                    additions: summary.totalAdditions,
                    deletions: summary.totalDeletions
                )
            }
            .padding(.horizontal, CompanionSpace.s12)
            .padding(.vertical, CompanionSpace.s10)

            if !summary.files.isEmpty {
                Divider().opacity(0.45)
                VStack(spacing: CompanionSpace.s0) {
                    ForEach(Array(summary.files.enumerated()), id: \.element.id) { index, file in
                        HStack(spacing: CompanionSpace.s10) {
                            Button { open(file) } label: {
                                HStack(spacing: CompanionSpace.s10) {
                                    Image(systemName: ArtifactFileKind.forPath(file.path).icon)
                                        .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                                        .foregroundStyle(CompanionTheme.inkMuted)
                                        .frame(minWidth: 16)
                                    Text(file.displayName)
                                        .companionFont(CompanionTheme.chrome(chromeSize))
                                        .foregroundStyle(CompanionTheme.inkSecondary)
                                        .lineLimit(1)
                                        .truncationMode(.middle)
                                    Spacer(minLength: 8)
                                }
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            DiffStatBadges(additions: file.additions, deletions: file.deletions)
                            if let onRevert { undoMenu(file, onRevert) }
                        }
                        .padding(.horizontal, CompanionSpace.s12)
                        .padding(.vertical, CompanionSpace.s8)
                        .accessibilityElement(children: .combine)
                        .accessibilityLabel("\(file.displayName), +\(file.additions) −\(file.deletions)")
                        if index < summary.files.count - 1 {
                            Divider().opacity(0.3).padding(.leading, CompanionSpace.s40)
                        }
                    }
                }
            }
        }
        .background(
            RoundedRectangle(cornerRadius: CompanionRadius.bubble, style: .continuous)
                .fill(CompanionTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: CompanionRadius.bubble, style: .continuous)
                        .stroke(CompanionTheme.borderSoft, lineWidth: 1)
                )
        )
        .accessibilityElement(children: .contain)
        .accessibilityLabel(headerTitle)
    }

    private func open(_ file: TurnFilesChangedFile) {
        guard let link = ChatFileLink.link(forPath: file.path) else { return }
        Haptics.selection()
        openURL(link)
    }

    private func undoMenu(_ file: TurnFilesChangedFile, _ onRevert: @escaping (TurnFilesChangedFile) -> Void) -> some View {
        Menu {
            Button(role: .destructive) { onRevert(file) } label: {
                Label("Undo changes to this file", systemImage: "arrow.uturn.backward")
            }
        } label: {
            Image(systemName: "ellipsis")
                .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                .foregroundStyle(CompanionTheme.inkMuted)
                .hitTarget()
        }
        .accessibilityLabel("File actions")
    }

    private var headerTitle: String {
        let n = summary.files.count
        return String(localized: "\(n) Files Changed")
    }
}
