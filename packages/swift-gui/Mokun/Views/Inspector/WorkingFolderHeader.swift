import AppKit
import SwiftUI

/// Header of a chat's Folder tab: the folder, what the chat may do there, its
/// toolbar, and one quiet line about what changed in this chat.
struct WorkingFolderHeader: View {
    let root: String?
    let status: WorkingFolderStatus
    let changedCount: Int
    let index: FolderIndexPresentation?
    let onRefresh: () -> Void
    let onCollapse: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            MokunPaneHeader {
                MokunSymbolImage(name: "folder", pointSize: MokunIconSize.inline, weight: .semibold)
                Text(root.map { URL(fileURLWithPath: $0).lastPathComponent } ?? String(localized: "No folder"))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .help(root ?? String(localized: "No folder"))
                if status.origin == .project {
                    MokunChip(size: .compact) { Text("Project folder") }
                        .help("Shared by every chat in this project. “Change working folder” picks a folder for this chat only.")
                }
                if status.access == .read {
                    MokunSymbolImage(name: "lock.fill", pointSize: MokunIconSize.tiny, weight: .semibold)
                        .help("Mokun can read this folder but not change it.")
                        .accessibilityLabel("Read-only folder")
                }
            } actions: {
                Group {
                    MokunToolbarButton(systemImage: "arrow.up.forward.app", help: "Reveal in Finder") { reveal() }
                    MokunToolbarButton(systemImage: "arrow.triangle.swap", help: "Change working folder") {
                        NotificationCenter.default.post(name: .mokunPickWorkingFolder, object: nil)
                    }
                    MokunToolbarButton(systemImage: "arrow.clockwise", help: "Refresh", action: onRefresh)
                    MokunToolbarButton(systemImage: "rectangle.compress.vertical", help: "Collapse folders", action: onCollapse)
                }
                .disabled(root?.isEmpty != false)
            }
            if changedCount > 0 || showsIndex {
                caption
            }
        }
    }

    /// The index shows while it works or needs a look; a finished index is the composer chip's news.
    private var showsIndex: Bool { index.map { $0.badge != .ready } ?? false }

    private var caption: some View {
        HStack(spacing: 8) {
            if changedCount > 0 {
                Text("\(changedCount) changed in this chat")
            }
            Spacer(minLength: 4)
            if let index, showsIndex {
                FolderIndexRing(fraction: index.fraction, badge: index.badge)
                if case .percent(let percent) = index.badge {
                    Text("\(percent) %").monospacedDigit()
                } else if let label = index.chipLabel {
                    Text(label)
                }
            }
        }
        .font(MokunType.chrome(MokunType.caption, weight: .medium))
        .foregroundStyle(MokunTheme.inkMuted)
        .lineLimit(1)
        .padding(.horizontal, 14)
        .padding(.bottom, 8)
        .help(index?.subtitle ?? "")
    }

    private func reveal() {
        guard let root else { return }
        NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: root)])
    }
}
